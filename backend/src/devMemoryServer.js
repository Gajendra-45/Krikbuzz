/**
 * Ephemeral local preview server using pg-mem (in-memory PostgreSQL emulator).
 * Runs the exact same SQL migrations, seed, Express API, WebSocket hub, and simulator.
 * For persistent storage, configure backend/.env with DATABASE_URL and run `npm start`.
 */
import http from 'node:http';
import { newDb } from 'pg-mem';
import { env } from './config/env.js';
import { setPool } from './database/db.js';
import { seedDatabase } from '../seeds/seed.js';
import { createApp } from './app.js';
import { wsHub } from './websocket/wsServer.js';
import { eventBus } from './websocket/redisBus.js';
import { simulatorManager } from './simulator/matchSimulator.js';
import { realMatchSyncService } from './services/realMatchSyncService.js';
import { commentaryWorker } from './workers/commentaryWorker.js';

async function startDevMemoryServer() {
  const mem = newDb({ autoCreateForeignKeyIndices: true });
  const pgAdapter = mem.adapters.createPg();
  const pool = new pgAdapter.Pool();
  setPool(pool);

  console.log('[DevMemory] Booting ephemeral in-memory PostgreSQL (pg-mem)...');
  await seedDatabase(pool);

  const app = createApp();
  const server = http.createServer(app);

  wsHub.attach(server);
  await eventBus.init((matchId, payload) => {
    wsHub.broadcast(matchId, payload);
  });

  commentaryWorker.setBroadcaster((matchId, payload) => {
    eventBus.publish(matchId, payload);
  });

  simulatorManager.setHooks({
    onBall: (matchId, payload) => eventBus.publish(matchId, payload),
    onMatchEvent: (matchId, payload) => eventBus.publish(matchId, payload),
    onOverScored: (matchId, scored) => {
      eventBus.publish(matchId, {
        type: 'leaderboard',
        matchId,
        innings: scored.innings,
        over: scored.over,
        actualBucket: scored.actualBucket,
        totalRuns: scored.totalRuns,
        scoredCount: scored.scoredCount,
        leaderboard: scored.leaderboard,
      });
    },
    onCommentaryNeeded: (ball) => commentaryWorker.enqueue(ball),
  });

  realMatchSyncService.setHooks({
    onBall: (matchId, payload) => eventBus.publish(matchId, payload),
    onMatchUpdate: (matchId, payload) => eventBus.publish(matchId, payload),
    onOverScored: (matchId, scored) => {
      eventBus.publish(matchId, {
        type: 'leaderboard',
        matchId,
        innings: scored.innings,
        over: scored.over,
        actualBucket: scored.actualBucket,
        totalRuns: scored.totalRuns,
        scoredCount: scored.scoredCount,
        leaderboard: scored.leaderboard,
      });
    },
  });

  await new Promise((resolve) => {
    server.listen(env.port, () => {
      console.log(`[DevMemory] Backend API ready at http://localhost:${env.port}`);
      console.log(`[DevMemory] WebSocket ready at ws://localhost:${env.port}/ws?matchId=${env.demoMatchId}`);
      console.log(`[DevMemory] Admin login: ${env.adminEmail} / ${env.adminPassword}`);
      resolve();
    });
  });

  simulatorManager.start(env.demoMatchId, env.simulatorIntervalMs);

  const shutdown = async (signal) => {
    console.log(`\n[DevMemory] Received ${signal}. Shutting down...`);
    simulatorManager.stopAll();
    realMatchSyncService.stopAll();
    await wsHub.close();
    await eventBus.close();
    await new Promise((resolve) => server.close(() => resolve()));
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startDevMemoryServer().catch((err) => {
  console.error('[DevMemory] Startup failed:', err);
  process.exit(1);
});
