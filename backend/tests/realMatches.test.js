import request from 'supertest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { cricketApiService } from '../src/services/cricketApiService.js';
import { realMatchSyncService } from '../src/services/realMatchSyncService.js';
import { matchRepository } from '../src/repositories/matchRepository.js';
import { ballRepository } from '../src/repositories/ballRepository.js';
import { setupTestDatabase, teardownTestDatabase } from './testDb.js';

const MOCK_EXTERNAL_ID = 'b12f428-98ab-4009-831d-493d325bc555';

function makeMockFetch() {
  let calls = 0;
  const fn = async (url) => {
    calls += 1;
    if (url.includes('/currentMatches')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          apikey: 'SECRET-KEY-SHOULD-NEVER-LEAK',
          status: 'success',
          info: { hitsToday: 12, hitsLimit: 100, totalRows: 1 },
          data: [
            {
              id: MOCK_EXTERNAL_ID,
              name: 'India vs England, 1st T20I',
              matchType: 't20',
              status: 'India need 45 runs in 30 balls',
              venue: 'Eden Gardens, Kolkata',
              date: '2026-12-22',
              dateTimeGMT: '2026-12-22T14:00:00',
              teams: ['India', 'England'],
              score: [{ r: 120, w: 3, o: 15.0, inning: 'India Inning 1' }],
              bbbEnabled: true,
              matchStarted: true,
              matchEnded: false,
            },
          ],
        }),
      };
    }
    if (url.includes('/match_info')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: 'success',
          info: { hitsToday: 13, hitsLimit: 100 },
          data: {
            id: MOCK_EXTERNAL_ID,
            name: 'India vs England, 1st T20I',
            matchType: 't20',
            status: 'India need 45 runs in 30 balls',
            venue: 'Eden Gardens, Kolkata',
            teams: ['India', 'England'],
            score: [{ r: 120, w: 3, o: 15.0, inning: 'India Inning 1' }],
            tossWinner: 'England',
            tossChoice: 'bowl',
            bbbEnabled: true,
            matchStarted: true,
            matchEnded: false,
          },
        }),
      };
    }
    if (url.includes('/match_scorecard')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: 'success',
          info: { hitsToday: 14, hitsLimit: 100 },
          data: {
            id: MOCK_EXTERNAL_ID,
            teams: ['India', 'England'],
            scorecard: [
              {
                inning: 'India Inning 1',
                batting: [
                  {
                    batsman: { id: 'p1', name: 'Suryakumar Yadav' },
                    dismissal: 'not out',
                    'dismissal-text': 'not out',
                    r: 62,
                    b: 34,
                    '4s': 6,
                    '6s': 3,
                    sr: 182.35,
                  },
                ],
                bowling: [
                  {
                    bowler: { id: 'b1', name: 'Jofra Archer' },
                    o: 3.0,
                    m: 0,
                    r: 28,
                    w: 1,
                    nb: 0,
                    wd: 1,
                    eco: 9.33,
                  },
                ],
                totals: { R: 120, O: 15.0, W: 3, RR: 8.0 },
              },
            ],
          },
        }),
      };
    }
    if (url.includes('/match_bbb')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: 'success',
          info: { hitsToday: 15, hitsLimit: 100 },
          data: {
            bbb: [
              {
                id: 'ext-ball-1',
                inning: 1,
                over: 15,
                ball: 1,
                batsman: 'Suryakumar Yadav',
                bowler: 'Jofra Archer',
                runs: 4,
                extras: 0,
                text: 'FOUR through extra cover!',
                isWicket: false,
                isLegal: true,
              },
              {
                id: 'ext-ball-2',
                inning: 1,
                over: 15,
                ball: 2,
                batsman: 'Suryakumar Yadav',
                bowler: 'Jofra Archer',
                runs: 6,
                extras: 0,
                text: 'SIX over deep square leg!',
                isWicket: false,
                isLegal: true,
              },
            ],
          },
        }),
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };
  return { fn, getCalls: () => calls };
}

describe('CricketData.org (CricAPI) Real Match Integration', () => {
  let pool;
  let app;
  let originalKey;
  let broadcastEvents;

  beforeAll(async () => {
    ({ pool } = await setupTestDatabase());
    app = createApp();
    originalKey = env.cricketApiKey;
    broadcastEvents = [];
    realMatchSyncService.setHooks({
      onBall: (matchId, evt) => broadcastEvents.push({ matchId, evt }),
      onMatchUpdate: (matchId, evt) => broadcastEvents.push({ matchId, evt }),
      onOverScored: () => {},
    });
  });

  beforeEach(() => {
    cricketApiService.clearCache();
    broadcastEvents.length = 0;
  });

  afterAll(async () => {
    realMatchSyncService.stopAll();
    cricketApiService.setFetchImplementation(null);
    env.cricketApiKey = originalKey;
    await teardownTestDatabase(pool);
  });

  test('returns 503 with clear message when CRICKET_API_KEY is missing', async () => {
    env.cricketApiKey = '';
    const statusRes = await request(app).get('/api/real/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.configured).toBe(false);

    const listRes = await request(app).get('/api/real/matches');
    expect(listRes.status).toBe(503);
    expect(listRes.body.code).toBe('CRICKET_API_NOT_CONFIGURED');
  });

  test('fetches currentMatches with caching and never leaks API key', async () => {
    env.cricketApiKey = 'SECRET-KEY-SHOULD-NEVER-LEAK';
    const mock = makeMockFetch();
    cricketApiService.setFetchImplementation(mock.fn);

    const first = await request(app).get('/api/real/matches');
    expect(first.status).toBe(200);
    expect(first.body.fromCache).toBe(false);
    expect(first.body.matches[0].id).toBe(`real_${MOCK_EXTERNAL_ID}`);
    expect(JSON.stringify(first.body)).not.toContain('SECRET-KEY-SHOULD-NEVER-LEAK');

    const second = await request(app).get('/api/real/matches');
    expect(second.status).toBe(200);
    expect(second.body.fromCache).toBe(true);
    expect(mock.getCalls()).toBe(1); // served from cache!
  });

  test('imports real match, deduplicates deliveries, broadcasts new balls, and never touches demo', async () => {
    env.cricketApiKey = 'SECRET-KEY-SHOULD-NEVER-LEAK';
    const mock = makeMockFetch();
    cricketApiService.setFetchImplementation(mock.fn);

    const imported = await request(app).post(`/api/real/matches/${MOCK_EXTERNAL_ID}/import`);
    expect(imported.status).toBe(201);
    expect(imported.body.newDeliveriesCount).toBe(2);

    const localId = `real_${MOCK_EXTERNAL_ID}`;
    const storedBalls1 = await ballRepository.findSince(localId, 0, 50);
    expect(storedBalls1.map((b) => Number(b.seq))).toEqual([1, 2]);
    expect(broadcastEvents.filter((e) => e.evt.type === 'ball').length).toBe(2);

    // Second sync with identical API payload MUST insert 0 duplicate deliveries
    broadcastEvents.length = 0;
    const resync = await request(app).post(`/api/real/matches/${MOCK_EXTERNAL_ID}/sync`);
    expect(resync.status).toBe(200);
    expect(resync.body.newDeliveriesCount).toBe(0);
    expect(broadcastEvents.filter((e) => e.evt.type === 'ball').length).toBe(0);

    // Demo match remains untouched
    const demo = await matchRepository.findById('demo');
    expect(demo.source).toBe('demo');
    expect(demo.home_team).toBe('India Blue');

    // Ask the Match works against the imported real match
    const askRes = await request(app)
      .post(`/api/matches/${localId}/ask`)
      .send({ question: 'Who is the top scorer?' });
    expect(askRes.status).toBe(200);
    expect(askRes.body.answer).toContain('Suryakumar Yadav');
    expect(askRes.body.answer).toContain('10');

    // Admin simulation MUST be refused on real-world matches
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: env.adminEmail,
      password: env.adminPassword,
    });
    const simAttempt = await request(app)
      .post(`/api/matches/${localId}/simulate`)
      .set('Authorization', `Bearer ${adminLogin.body.token}`)
      .send({ action: 'step' });
    expect(simAttempt.status).toBe(400);
    expect(simAttempt.body.code).toBe('REAL_MATCH_NO_SIMULATION');
  });

  test('handles exhausted quota / failure responses cleanly with HTTP 429', async () => {
    env.cricketApiKey = 'SECRET-KEY-SHOULD-NEVER-LEAK';
    cricketApiService.setFetchImplementation(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'failure',
        reason: 'Blocked — daily hits limit exceeded',
        info: { hitsToday: 100, hitsLimit: 100 },
      }),
    }));

    const res = await request(app).get('/api/real/matches');
    expect(res.status).toBe(429);
    expect(res.body.code).toBe('CRICKET_API_QUOTA_EXHAUSTED');
    expect(res.body.error).toContain('quota exhausted');
  });
});
