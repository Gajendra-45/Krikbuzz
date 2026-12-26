import http from 'node:http';
import { env, assertProductionEnv } from './config/env.js';
import { createApp } from './app.js';
import { wsHub } from './websocket/wsServer.js';
import { eventBus } from './websocket/redisBus.js';
import { simulatorManager } from './simulator/matchSimulator.js';
import { realMatchSyncService } from './services/realMatchSyncService.js';
import { commentaryWorker } from './workers/commentaryWorker.js';
import { closePool } from './database/db.js';
import { seedDatabase } from '../seeds/seed.js';

export function wireRealTimePipeline() {
  commentaryWorker.setBroadcaster((matchId, payload) => {
    eventBus.publish(matchId, payload);
  });

  simulatorManager.setHooks({
    onBall: (matchId, payload) => {
      eventBus.publish(matchId, payload);
    },
    onMatchEvent: (matchId, payload) => {
      eventBus.publish(matchId, payload);
    },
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
    onCommentaryNeeded: (ball) => {
      commentaryWorker.enqueue(ball);
    },
  });

  realMatchSyncService.setHooks({
    onBall: (matchId, payload) => {
      eventBus.publish(matchId, payload);
    },
    onMatchUpdate: (matchId, payload) => {
      eventBus.publish(matchId, payload);
    },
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
}

async function startServer() {
  assertProductionEnv();

  // Run migrations and ensure demo match + admin seed exist
  await seedDatabase();

  const app = createApp();
  const server = http.createServer(app);

  // Attach native WebSocket server at /ws
  wsHub.attach(server);

  // Initialize event bus (Redis Pub/Sub if REDIS_URL is set, else local direct dispatch)
  await eventBus.init((matchId, payload) => {
    wsHub.broadcast(matchId, payload);
  });

  wireRealTimePipeline();

  await new Promise((resolve) => {
    server.listen(env.port, () => {
      console.log(`[Server] Krikbuzz Live backend listening on http://localhost:${env.port}`);
      console.log(`[Server] WebSocket endpoint ready at ws://localhost:${env.port}/ws?matchId=${env.demoMatchId}`);
      resolve();
    });
  });

  // Start the independent always-live demo match simulator ONCE
  if (env.simulatorAutoStart) {
    simulatorManager.start(env.demoMatchId, env.simulatorIntervalMs);
  }

  // Graceful shutdown
  const shutdown = async (signal) => {
    console.log(`\n[Server] Received ${signal}. Shutting down gracefully...`);
    simulatorManager.stopAll();
    realMatchSyncService.stopAll();
    await wsHub.close();
    await eventBus.close();
    await new Promise((resolve) => server.close(() => resolve()));
    await closePool();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch(async (err) => {
  console.error('[Server] Fatal startup error:', err);
  await closePool();
  process.exit(1);
});
