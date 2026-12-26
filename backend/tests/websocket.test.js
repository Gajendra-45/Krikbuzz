import http from 'node:http';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { wsHub } from '../src/websocket/wsServer.js';
import { simulatorManager } from '../src/simulator/matchSimulator.js';
import { setupTestDatabase, teardownTestDatabase } from './testDb.js';

function openClient(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    ws.on('message', (data) => {
      try {
        messages.push(JSON.parse(data.toString()));
      } catch {
        // ignore
      }
    });
    ws.on('open', () => resolve({ ws, messages }));
    ws.on('error', reject);
  });
}

function waitForCondition(predicate, timeoutMs = 4000, intervalMs = 25) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (predicate()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error('Condition timed out'));
      }
    }, intervalMs);
  });
}

describe('WebSocket Real-Time & Missed-Ball Replay (M3)', () => {
  let pool;
  let server;
  let port;

  beforeAll(async () => {
    ({ pool } = await setupTestDatabase());
    const app = createApp();
    server = http.createServer(app);
    wsHub.attach(server);
    simulatorManager.setHooks({
      onBall: (matchId, payload) => wsHub.broadcast(matchId, payload),
      onCommentaryNeeded: () => {},
      onOverScored: () => {},
      onMatchEvent: () => {},
    });
    await new Promise((resolve) => {
      server.listen(0, () => {
        port = server.address().port;
        resolve();
      });
    });
  });

  afterAll(async () => {
    simulatorManager.stopAll();
    await wsHub.close();
    await new Promise((resolve) => server.close(() => resolve()));
    await teardownTestDatabase(pool);
  });

  test('replays missed balls in strict ascending order with zero duplicates after reconnect', async () => {
    // Seed 5 deliveries before client connects
    for (let i = 0; i < 5; i++) {
      await simulatorManager.generateNextBall('demo', {
        batterRuns: 1, extraRuns: 0, extraType: null, totalRuns: 1, isWicket: false, wicketType: null, isLegal: true,
      });
    }

    // Reconnect client claiming it last saw seq=2
    const client = await openClient(`ws://127.0.0.1:${port}/ws?matchId=demo&since=2`);
    await waitForCondition(() => client.messages.some((m) => m.type === 'connected'));

    const replayedSeqs = client.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
    expect(replayedSeqs).toEqual([3, 4, 5]);

    // Generate live ball #6 and verify immediate delivery with no duplicate
    await simulatorManager.generateNextBall('demo', {
      batterRuns: 4, extraRuns: 0, extraType: null, totalRuns: 4, isWicket: false, wicketType: null, isLegal: true,
    });
    await waitForCondition(() => client.messages.filter((m) => m.type === 'ball').length === 4);

    const allSeqs = client.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
    expect(allSeqs).toEqual([3, 4, 5, 6]);
    expect(new Set(allSeqs).size).toBe(allSeqs.length);

    client.ws.close();
  });

  test('fans out live deliveries to 50 simultaneous clients under 1 second with no missing or duplicate seqs', async () => {
    const clients = await Promise.all(
      Array.from({ length: 50 }, () => openClient(`ws://127.0.0.1:${port}/ws?matchId=demo&since=6`))
    );
    await waitForCondition(() => clients.every((c) => c.messages.some((m) => m.type === 'connected')));

    const startedAt = Date.now();
    await simulatorManager.generateNextBall('demo', {
      batterRuns: 6, extraRuns: 0, extraType: null, totalRuns: 6, isWicket: false, wicketType: null, isLegal: true,
    });
    await waitForCondition(() =>
      clients.every((c) => c.messages.some((m) => m.type === 'ball' && m.seq === 7))
    );
    const fanOutMs = Date.now() - startedAt;

    expect(fanOutMs).toBeLessThan(1000);
    for (const c of clients) {
      const seqs = c.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
      expect(seqs).toEqual([7]);
      c.ws.close();
    }
  });
});
