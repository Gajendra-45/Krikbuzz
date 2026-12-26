import request from 'supertest';
import { createApp } from '../src/app.js';
import { simulatorManager } from '../src/simulator/matchSimulator.js';
import { predictionService } from '../src/services/predictionService.js';
import { setupTestDatabase, teardownTestDatabase } from './testDb.js';

describe('Predictions & Leaderboard Engine (M4)', () => {
  let pool;
  let app;
  let tokenA;
  let tokenB;
  let tokenC;

  beforeAll(async () => {
    ({ pool } = await setupTestDatabase());
    app = createApp();
    simulatorManager.setHooks({ onBall: () => {}, onCommentaryNeeded: () => {}, onOverScored: () => {}, onMatchEvent: () => {} });

    const uA = await request(app).post('/api/auth/signup').send({ name: 'Alice', email: 'alice@test.com', password: 'password123' });
    const uB = await request(app).post('/api/auth/signup').send({ name: 'Bob', email: 'bob@test.com', password: 'password123' });
    const uC = await request(app).post('/api/auth/signup').send({ name: 'Charlie', email: 'charlie@test.com', password: 'password123' });
    tokenA = uA.body.token;
    tokenB = uB.body.token;
    tokenC = uC.body.token;
  });

  afterAll(async () => {
    simulatorManager.stopAll();
    await teardownTestDatabase(pool);
  });

  test('allows one prediction per user per over and rejects duplicate', async () => {
    const okA = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ innings: 1, over: 1, bucket: '6-10' }); // exact (will score 8 runs)
    expect(okA.status).toBe(201);

    const dup = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ innings: 1, over: 1, bucket: '0-5' });
    expect(dup.status).toBe(409);

    const okB = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ innings: 1, over: 1, bucket: '11+' }); // adjacent
    expect(okB.status).toBe(201);

    const okC = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({ innings: 1, over: 2, bucket: '0-5' });
    expect(okC.status).toBe(201);
  });

  test('locks predictions once first delivery of that over is bowled', async () => {
    await simulatorManager.generateNextBall('demo', {
      batterRuns: 2, extraRuns: 0, extraType: null, totalRuns: 2, isWicket: false, wicketType: null, isLegal: true,
    });

    const locked = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${tokenC}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(locked.status).toBe(409);
  });

  test('scores exact (10) and adjacent (3) once per over and updates leaderboard rankings', async () => {
    // Finish over 1: already 2 runs + 5 more balls = 8 runs total => bucket '6-10'
    const outcomes = [2, 1, 1, 1, 1];
    let lastResult = null;
    for (const r of outcomes) {
      lastResult = await simulatorManager.generateNextBall('demo', {
        batterRuns: r, extraRuns: 0, extraType: null, totalRuns: r, isWicket: false, wicketType: null, isLegal: true,
      });
    }
    let scored = null;
    if (lastResult?.scoringPromise) {
      scored = await lastResult.scoringPromise;
    }
    expect(scored?.actualBucket).toBe('6-10');
    expect(scored?.totalRuns).toBe(8);

    // Scoring a completed over that was already auto-scored MUST be a no-op (idempotent)
    const duplicateScoreAttempt = await predictionService.scoreCompletedOver('demo', 1, 1, 1);
    expect(duplicateScoreAttempt).toBeNull();

    const boardRes = await request(app).get('/api/matches/demo/leaderboard');
    expect(boardRes.status).toBe(200);
    expect(boardRes.body.leaderboard[0]).toMatchObject({
      name: 'Alice',
      totalPoints: 10,
      correctPredictions: 1,
      rank: 1,
    });
    expect(boardRes.body.leaderboard[1]).toMatchObject({
      name: 'Bob',
      totalPoints: 3,
      correctPredictions: 0,
      rank: 2,
    });
  });
});
