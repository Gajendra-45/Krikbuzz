import request from 'supertest';
import { createApp } from '../src/app.js';
import { simulatorManager } from '../src/simulator/matchSimulator.js';
import { setupTestDatabase, teardownTestDatabase } from './testDb.js';
import { chatRateLimiter } from '../src/utils/rateLimiter.js';
import { setGeminiMock } from '../src/ai/geminiClient.js';
import { generateBallCommentary } from '../src/ai/commentaryService.js';
import { REFUSAL_MESSAGE, validateNumericGrounding } from '../src/ai/askService.js';

describe('Fan Chat Moderation (M5) & Grounded AI (M6)', () => {
  let pool;
  let app;
  let token;

  beforeAll(async () => {
    ({ pool } = await setupTestDatabase());
    app = createApp();
    chatRateLimiter.reset();
    simulatorManager.setHooks({ onBall: () => {}, onCommentaryNeeded: () => {}, onOverScored: () => {}, onMatchEvent: () => {} });

    const signup = await request(app).post('/api/auth/signup').send({
      name: 'Chatter',
      email: 'chatter@test.com',
      password: 'password123',
    });
    token = signup.body.token;

    // Seed a few deliveries for grounded Ask the Match queries
    await simulatorManager.generateNextBall('demo', {
      batterRuns: 6, extraRuns: 0, extraType: null, totalRuns: 6, isWicket: false, wicketType: null, isLegal: true,
    });
    await simulatorManager.generateNextBall('demo', {
      batterRuns: 4, extraRuns: 0, extraType: null, totalRuns: 4, isWicket: false, wicketType: null, isLegal: true,
    });
    await simulatorManager.generateNextBall('demo', {
      batterRuns: 0, extraRuns: 0, extraType: null, totalRuns: 0, isWicket: true, wicketType: 'bowled', isLegal: true,
    });
  });

  afterAll(async () => {
    setGeminiMock(null);
    simulatorManager.stopAll();
    await teardownTestDatabase(pool);
  });

  test('chat requires auth, persists approved messages, and blocks abusive content with HTTP 422', async () => {
    const unauth = await request(app).post('/api/matches/demo/chat').send({ text: 'Hello!' });
    expect(unauth.status).toBe(401);

    const blocked = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'You are an absolute fucking idiot' });
    expect(blocked.status).toBe(422);

    const ok = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'What a brilliant six!' });
    expect(ok.status).toBe(201);

    const history = await request(app).get('/api/matches/demo/chat');
    expect(history.body.messages.length).toBe(1);
    expect(history.body.messages[0].text).toBe('What a brilliant six!');
  });

  test('chat enforces 5 messages per 10 seconds per user rate limit', async () => {
    chatRateLimiter.reset();
    const statuses = [];
    for (let i = 0; i < 6; i++) {
      const res = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ text: `Cheer number ${i + 1}!` });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
    expect(statuses[5]).toBe(429);
  });

  test('AI commentary falls back deterministically when Gemini fails', async () => {
    setGeminiMock(async () => {
      throw new Error('Provider outage');
    });

    const result = await generateBallCommentary({
      over: 1,
      ball: 1,
      batsman: 'Aarav Sharma',
      bowler: 'Owen Bennett',
      batterRuns: 6,
      extraRuns: 0,
      extraType: null,
      totalRuns: 6,
      isWicket: false,
      wicketType: null,
      isLegal: true,
    });

    expect(result.source).toBe('fallback');
    expect(result.commentary).toContain('SIX');
    setGeminiMock(null);
  });

  test('Ask the Match answers grounded questions, rejects hallucinated numbers, and refuses unsupported queries', async () => {
    const topRes = await request(app).post('/api/matches/demo/ask').send({ question: 'Who is the top scorer?' });
    expect(topRes.status).toBe(200);
    expect(topRes.body.answer).toContain('Aarav Sharma');
    expect(topRes.body.answer).toContain('10'); // 6 + 4

    const wktRes = await request(app).post('/api/matches/demo/ask').send({ question: 'How many wickets have fallen?' });
    expect(wktRes.status).toBe(200);
    expect(wktRes.body.answer).toContain('1');

    const unsupported = await request(app).post('/api/matches/demo/ask').send({ question: 'What is the weather tomorrow?' });
    expect(unsupported.status).toBe(200);
    expect(unsupported.body.answer).toBe(REFUSAL_MESSAGE);

    // Numeric grounding validator catches hallucinated numbers
    expect(validateNumericGrounding('Aarav scored 10 runs off 3 balls.', { runs: 10, balls: 3 })).toBe(true);
    expect(validateNumericGrounding('Aarav scored 99 runs!', { runs: 10, balls: 3 })).toBe(false);

    // If Gemini hallucinates a wrong number, askService falls back to deterministic exact answer
    setGeminiMock(async () => 'Aarav Sharma has scored 74 runs!');
    const guarded = await request(app).post('/api/matches/demo/ask').send({ question: 'Who is the top scorer?' });
    expect(guarded.body.source).toBe('deterministic_validated');
    expect(guarded.body.answer).toContain('10');
    setGeminiMock(null);
  });
});
