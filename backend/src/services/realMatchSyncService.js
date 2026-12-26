import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { withTransaction } from '../database/db.js';
import { matchRepository } from '../repositories/matchRepository.js';
import { ballRepository } from '../repositories/ballRepository.js';
import { cricketApiService, toRealMatchId } from './cricketApiService.js';
import { computeMatchScoreboard, serializeBall } from './scoreService.js';
import { predictionService } from './predictionService.js';

/**
 * Synchronizes real-world CricketData.org matches into PostgreSQL & the existing WebSocket hub.
 *
 * Strict guarantees:
 * - NEVER creates fake/simulated deliveries for real-world matches.
 * - NEVER touches or overwrites the `demo` match.
 * - Deduplicates real deliveries via `external_ball_key` before assigning strictly increasing `seq`.
 * - Respects provider quotas by defaulting to >= 60s sync intervals (minimum 15s).
 */
class RealMatchSyncService {
  constructor() {
    this.timers = new Map();
    this.inFlight = new Set();
    this.hooks = {
      onBall: null,
      onMatchUpdate: null,
      onOverScored: null,
    };
  }

  setHooks(hooks) {
    this.hooks = { ...this.hooks, ...hooks };
  }

  getActiveSyncs() {
    return Array.from(this.timers.entries()).map(([matchId, entry]) => ({
      matchId,
      externalMatchId: entry.externalMatchId,
      intervalMs: entry.intervalMs,
      lastRunAt: entry.lastRunAt,
    }));
  }

  isSyncing(matchId) {
    return this.timers.has(matchId);
  }

  startSync(externalMatchId, intervalMs = env.cricketSyncIntervalMs) {
    const matchId = toRealMatchId(externalMatchId);
    if (this.timers.has(matchId)) {
      return {
        matchId,
        externalMatchId,
        intervalMs: this.timers.get(matchId).intervalMs,
        alreadyRunning: true,
      };
    }

    const safeInterval = Math.max(15000, intervalMs);
    const entry = {
      externalMatchId,
      intervalMs: safeInterval,
      lastRunAt: null,
      handle: null,
    };

    entry.handle = setInterval(() => {
      entry.lastRunAt = new Date().toISOString();
      this.syncMatch(externalMatchId, { bypassCache: false }).catch((err) => {
        console.warn(`[RealSync:${matchId}] Sync error:`, err.message);
      });
    }, safeInterval);

    if (entry.handle.unref) {
      entry.handle.unref();
    }

    this.timers.set(matchId, entry);
    return { matchId, externalMatchId, intervalMs: safeInterval, alreadyRunning: false };
  }

  stopSync(matchIdOrExternalId) {
    const matchId = matchIdOrExternalId.startsWith('real_')
      ? matchIdOrExternalId
      : toRealMatchId(matchIdOrExternalId);
    const entry = this.timers.get(matchId);
    if (entry) {
      clearInterval(entry.handle);
      this.timers.delete(matchId);
      return true;
    }
    return false;
  }

  stopAll() {
    for (const matchId of Array.from(this.timers.keys())) {
      this.stopSync(matchId);
    }
  }

  async syncMatch(externalMatchId, { bypassCache = false, includeBallByBall = true } = {}) {
    const matchId = toRealMatchId(externalMatchId);
    if (this.inFlight.has(matchId)) {
      return { matchId, skipped: true, reason: 'Sync already in progress' };
    }
    this.inFlight.add(matchId);

    try {
      // 1. Fetch match info (always required)
      const infoRes = await cricketApiService.getMatchInfo(externalMatchId, { bypassCache });
      const normalized = infoRes.match;

      // 2. Fetch detailed scorecard if available (non-fatal if plan restricts or delays)
      let scorecardInnings = null;
      let scorecardNotice = null;
      try {
        const scRes = await cricketApiService.getMatchScorecard(externalMatchId, {
          homeTeam: normalized.homeTeam,
          awayTeam: normalized.awayTeam,
          bypassCache,
        });
        if (scRes.innings.length > 0) {
          scorecardInnings = scRes.innings;
        }
      } catch (err) {
        scorecardNotice = err.message;
      }

      // 3. Fetch ball-by-ball ONLY if requested & enabled (or attempt gracefully when plan permits)
      let bbbResult = { supported: false, deliveries: [], message: null };
      if (includeBallByBall && normalized.bbbEnabled) {
        try {
          bbbResult = await cricketApiService.getMatchBallByBall(externalMatchId, { bypassCache });
        } catch (err) {
          bbbResult = { supported: false, deliveries: [], message: err.message };
        }
      } else if (includeBallByBall && !normalized.bbbEnabled) {
        bbbResult.message = 'Ball-by-ball feed is not enabled for this match on CricketData.org.';
      }

      // 4. Persist real match & deduplicated deliveries atomically
      const { savedMatch, insertedBalls, completedOvers } = await withTransaction(async (client) => {
        const upserted = await matchRepository.upsertRealMatch(
          {
            ...normalized,
            scorecardJson: scorecardInnings ? JSON.stringify(scorecardInnings) : null,
            syncError: null,
          },
          client
        );

        let currentMaxSeq = await ballRepository.getMaxSeq(matchId, client);
        const newBalls = [];
        const touchedOvers = new Map();

        for (const delivery of bbbResult.deliveries) {
          const exists = await ballRepository.findByExternalKey(matchId, delivery.externalBallKey, client);
          if (exists) {
            continue;
          }
          currentMaxSeq += 1;
          const inserted = await ballRepository.insertBall(
            {
              id: crypto.randomUUID(),
              matchId,
              matchCycle: 1,
              seq: currentMaxSeq,
              ...delivery,
            },
            client
          );
          const serialized = serializeBall(inserted);
          newBalls.push(serialized);

          const ovKey = `${serialized.innings}:${serialized.over}`;
          touchedOvers.set(ovKey, { innings: serialized.innings, over: serialized.over });
        }

        if (newBalls.length > 0) {
          await matchRepository.updateState(matchId, { lastSeq: currentMaxSeq }, client);
          upserted.last_seq = currentMaxSeq;
        }

        // Check if any touched over now has >= 6 legal deliveries so predictions can score cleanly
        const doneOvers = [];
        for (const ov of touchedOvers.values()) {
          const overBalls = await ballRepository.findByOver(matchId, 1, ov.innings, ov.over, client);
          const legalCount = overBalls.filter((b) => Boolean(b.is_legal)).length;
          if (legalCount >= 6) {
            doneOvers.push(ov);
          }
        }

        return { savedMatch: upserted, insertedBalls: newBalls, completedOvers: doneOvers };
      });

      // 5. Broadcast newly persisted deliveries over the existing WebSocket hub
      if (this.hooks.onBall) {
        for (const ball of insertedBalls) {
          this.hooks.onBall(matchId, {
            type: 'ball',
            seq: ball.seq,
            ball,
          });
        }
      }

      // 6. Score predictions idempotently for any real over completed by new balls
      for (const ov of completedOvers) {
        predictionService
          .scoreCompletedOver(matchId, 1, ov.innings, ov.over)
          .then((scored) => {
            if (scored && this.hooks.onOverScored) {
              this.hooks.onOverScored(matchId, scored);
            }
          })
          .catch((err) => {
            console.warn(`[RealSync:${matchId}] Prediction scoring failed:`, err.message);
          });
      }

      const cycleBalls = await ballRepository.findByCycle(matchId, 1);
      const scoreboard = computeMatchScoreboard(savedMatch, cycleBalls);

      if (this.hooks.onMatchUpdate) {
        this.hooks.onMatchUpdate(matchId, {
          type: 'match_update',
          matchId,
          match: scoreboard,
        });
      }

      return {
        matchId,
        match: scoreboard,
        newDeliveriesCount: insertedBalls.length,
        ballByBallSupported: bbbResult.supported,
        notices: [scorecardNotice, bbbResult.message].filter(Boolean),
        quota: cricketApiService.getStatus().quota,
      };
    } catch (err) {
      await matchRepository.setSyncError(matchId, err.message).catch(() => {});
      throw err;
    } finally {
      this.inFlight.delete(matchId);
    }
  }
}

export const realMatchSyncService = new RealMatchSyncService();
