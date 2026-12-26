import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { withTransaction } from '../database/db.js';
import { matchRepository } from '../repositories/matchRepository.js';
import { ballRepository } from '../repositories/ballRepository.js';
import { getRoster } from './teams.js';
import {
  formatOvers,
  oversAsNumber,
  serializeBall,
} from '../services/scoreService.js';
import { buildFallbackCommentary } from '../ai/commentaryService.js';
import { predictionService } from '../services/predictionService.js';

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'run out', 'stumped'];

/**
 * Generates a realistic cricket delivery outcome using weighted probabilities.
 * Can accept a custom rng function for deterministic unit testing.
 */
export function generateDeliveryOutcome(rng = Math.random) {
  const roll = rng();

  // ~5% wide
  if (roll < 0.05) {
    return {
      batterRuns: 0,
      extraRuns: 1,
      extraType: 'wide',
      totalRuns: 1,
      isWicket: false,
      wicketType: null,
      isLegal: false,
    };
  }
  // ~2% no-ball (occasionally hit for runs)
  if (roll < 0.07) {
    const bat = rng() < 0.35 ? 4 : rng() < 0.65 ? 1 : 0;
    return {
      batterRuns: bat,
      extraRuns: 1,
      extraType: 'noball',
      totalRuns: bat + 1,
      isWicket: false,
      wicketType: null,
      isLegal: false,
    };
  }
  // ~2% leg-bye / bye
  if (roll < 0.09) {
    const extraType = rng() < 0.6 ? 'legbye' : 'bye';
    const runs = rng() < 0.8 ? 1 : 2;
    return {
      batterRuns: 0,
      extraRuns: runs,
      extraType,
      totalRuns: runs,
      isWicket: false,
      wicketType: null,
      isLegal: true,
    };
  }
  // ~5.5% wicket
  if (roll < 0.145) {
    const wicketType = WICKET_TYPES[Math.floor(rng() * WICKET_TYPES.length)];
    return {
      batterRuns: 0,
      extraRuns: 0,
      extraType: null,
      totalRuns: 0,
      isWicket: true,
      wicketType,
      isLegal: true,
    };
  }
  // ~26% dot ball
  if (roll < 0.405) {
    return {
      batterRuns: 0,
      extraRuns: 0,
      extraType: null,
      totalRuns: 0,
      isWicket: false,
      wicketType: null,
      isLegal: true,
    };
  }
  // ~30% single
  if (roll < 0.705) {
    return {
      batterRuns: 1,
      extraRuns: 0,
      extraType: null,
      totalRuns: 1,
      isWicket: false,
      wicketType: null,
      isLegal: true,
    };
  }
  // ~11% double
  if (roll < 0.815) {
    return {
      batterRuns: 2,
      extraRuns: 0,
      extraType: null,
      totalRuns: 2,
      isWicket: false,
      wicketType: null,
      isLegal: true,
    };
  }
  // ~2% triple
  if (roll < 0.835) {
    return {
      batterRuns: 3,
      extraRuns: 0,
      extraType: null,
      totalRuns: 3,
      isWicket: false,
      wicketType: null,
      isLegal: true,
    };
  }
  // ~11% four
  if (roll < 0.945) {
    return {
      batterRuns: 4,
      extraRuns: 0,
      extraType: null,
      totalRuns: 4,
      isWicket: false,
      wicketType: null,
      isLegal: true,
    };
  }
  // ~5.5% six
  return {
    batterRuns: 6,
    extraRuns: 0,
    extraType: null,
    totalRuns: 6,
    isWicket: false,
    wicketType: null,
    isLegal: true,
  };
}

/**
 * Reconstructs the current batting pair, bowler, and totals strictly from persisted DB balls.
 * Guarantees the simulator never generates the next ball from stale in-memory state.
 */
function deriveCurrentCreaseState(matchRow, inningsBalls) {
  const battingTeam = matchRow.current_innings === 2 ? matchRow.away_team : matchRow.home_team;
  const bowlingTeam = matchRow.current_innings === 2 ? matchRow.home_team : matchRow.away_team;
  const battingRoster = getRoster(battingTeam).batters;
  const bowlingRoster = getRoster(bowlingTeam).bowlers;

  let totalRuns = 0;
  let totalWickets = 0;
  let legalBalls = 0;
  let nextBatterIdx = 2;
  let striker = battingRoster[0];
  let nonStriker = battingRoster[1];

  for (const ball of inningsBalls) {
    totalRuns += Number(ball.total_runs);
    const isLegal = Boolean(ball.is_legal);
    const isWicket = Boolean(ball.is_wicket);
    const batterRuns = Number(ball.batter_runs);
    const extraRuns = Number(ball.extra_runs);
    const extraType = ball.extra_type;

    if (isWicket) {
      totalWickets += 1;
      const incoming = battingRoster[Math.min(nextBatterIdx, battingRoster.length - 1)];
      nextBatterIdx += 1;
      striker = incoming;
    }

    // Rotate strike on odd batter runs or odd byes/leg-byes
    const runningRuns = extraType === 'bye' || extraType === 'legbye' ? extraRuns : batterRuns;
    if (!isWicket && runningRuns % 2 === 1) {
      [striker, nonStriker] = [nonStriker, striker];
    }

    if (isLegal) {
      legalBalls += 1;
      if (legalBalls % 6 === 0) {
        [striker, nonStriker] = [nonStriker, striker];
      }
    }
  }

  const nextOverNumber = Math.floor(legalBalls / 6) + 1;
  const nextBallInOver = (legalBalls % 6) + 1;
  const bowler = bowlingRoster[(nextOverNumber - 1) % bowlingRoster.length];

  return {
    battingTeam,
    bowlingTeam,
    totalRuns,
    totalWickets,
    legalBalls,
    striker,
    nonStriker,
    bowler,
    nextOverNumber,
    nextBallInOver,
  };
}

class MatchSimulatorManager {
  constructor() {
    this.timers = new Map();
    this.inFlight = new Set();
    this.hooks = {
      onBall: null,
      onCommentaryNeeded: null,
      onOverScored: null,
      onMatchEvent: null,
    };
  }

  setHooks(hooks) {
    this.hooks = { ...this.hooks, ...hooks };
  }

  isRunning(matchId) {
    return this.timers.has(matchId);
  }

  getStatus(matchId = env.demoMatchId) {
    return {
      matchId,
      running: this.timers.has(matchId),
      inFlight: this.inFlight.has(matchId),
      intervalMs: this.timers.get(matchId)?.intervalMs || null,
      activeSimulators: Array.from(this.timers.keys()),
    };
  }

  start(matchId = env.demoMatchId, intervalMs = env.simulatorIntervalMs) {
    // Prevent duplicate simulator loops for the same match
    if (this.timers.has(matchId)) {
      return this.getStatus(matchId);
    }

    const safeInterval = Math.max(500, Math.min(intervalMs, 30000));
    const handle = setInterval(() => {
      this.generateNextBall(matchId).catch((err) => {
        console.error(`[Simulator:${matchId}] Delivery error:`, err.message);
      });
    }, safeInterval);

    if (handle.unref) {
      handle.unref();
    }

    this.timers.set(matchId, { handle, intervalMs: safeInterval });
    console.log(`[Simulator] Started live loop for match "${matchId}" every ${safeInterval}ms.`);
    return this.getStatus(matchId);
  }

  stop(matchId = env.demoMatchId) {
    const entry = this.timers.get(matchId);
    if (entry) {
      clearInterval(entry.handle);
      this.timers.delete(matchId);
      console.log(`[Simulator] Stopped loop for match "${matchId}".`);
    }
    return this.getStatus(matchId);
  }

  restart(matchId = env.demoMatchId, intervalMs = env.simulatorIntervalMs) {
    this.stop(matchId);
    return this.start(matchId, intervalMs);
  }

  stopAll() {
    for (const matchId of Array.from(this.timers.keys())) {
      this.stop(matchId);
    }
  }

  /**
   * Atomically generates, persists, and publishes one delivery.
   * Accepts an optional outcome override for deterministic testing.
   */
  async generateNextBall(matchId = env.demoMatchId, outcomeOverride = null) {
    // Serialize per match so concurrent ticks can never race on seq
    if (this.inFlight.has(matchId)) {
      return null;
    }
    this.inFlight.add(matchId);

    try {
      const txResult = await withTransaction(async (client) => {
        const matchRow = await matchRepository.findById(matchId, client);
        if (!matchRow) {
          throw new Error(`Match not found: ${matchId}`);
        }

        let matchCycle = Number(matchRow.match_cycle || 1);
        let currentInnings = Number(matchRow.current_innings || 1);
        const totalOvers = Number(matchRow.total_overs || 20);
        let target = matchRow.target !== null && matchRow.target !== undefined ? Number(matchRow.target) : null;
        let resultText = matchRow.result_text || null;

        // If previous match cycle completed, transition smoothly into a new cycle
        // without deleting or overwriting ANY existing ball rows!
        if (matchRow.status === 'completed') {
          matchCycle += 1;
          currentInnings = 1;
          target = null;
          resultText = null;
          await matchRepository.updateState(
            matchId,
            {
              status: 'live',
              matchCycle,
              currentInnings: 1,
              currentOver: 0.0,
              legalBalls: 0,
              totalRuns: 0,
              totalWickets: 0,
              target: null,
              battingTeam: matchRow.home_team,
              bowlingTeam: matchRow.away_team,
              resultText: null,
            },
            client
          );
          matchRow.status = 'live';
          matchRow.match_cycle = matchCycle;
          matchRow.current_innings = 1;
          matchRow.target = null;
        }

        const cycleBalls = await ballRepository.findByCycle(matchId, matchCycle, client);
        const inningsBalls = cycleBalls.filter((b) => Number(b.innings) === currentInnings);
        const maxSeq = await ballRepository.getMaxSeq(matchId, client);
        const nextSeq = maxSeq + 1;

        const state = deriveCurrentCreaseState(matchRow, inningsBalls);
        const outcome = outcomeOverride || generateDeliveryOutcome();

        // Ball number within the over: legal deliveries are 1..6; extras keep current slot
        const ballNumber = outcome.isLegal
          ? state.nextBallInOver
          : Math.min(6, state.nextBallInOver);

        const initialCommentary = buildFallbackCommentary({
          over: state.nextOverNumber,
          ball: ballNumber,
          batsman: state.striker,
          bowler: state.bowler,
          batterRuns: outcome.batterRuns,
          extraRuns: outcome.extraRuns,
          extraType: outcome.extraType,
          totalRuns: outcome.totalRuns,
          isWicket: outcome.isWicket,
          wicketType: outcome.wicketType,
          dismissedBatsman: outcome.isWicket ? state.striker : null,
          isLegal: outcome.isLegal,
        });

        const insertedRow = await ballRepository.insertBall(
          {
            id: crypto.randomUUID(),
            matchId,
            matchCycle,
            seq: nextSeq,
            innings: currentInnings,
            overNumber: state.nextOverNumber,
            ballNumber,
            batsman: state.striker,
            nonStriker: state.nonStriker,
            bowler: state.bowler,
            batterRuns: outcome.batterRuns,
            extraRuns: outcome.extraRuns,
            extraType: outcome.extraType,
            totalRuns: outcome.totalRuns,
            isWicket: outcome.isWicket,
            wicketType: outcome.wicketType,
            dismissedBatsman: outcome.isWicket ? state.striker : null,
            isLegal: outcome.isLegal,
            commentary: initialCommentary,
            commentarySource: 'fallback',
          },
          client
        );

        const newTotalRuns = state.totalRuns + outcome.totalRuns;
        const newTotalWickets = state.totalWickets + (outcome.isWicket ? 1 : 0);
        const newLegalBalls = state.legalBalls + (outcome.isLegal ? 1 : 0);
        const overCompleted = outcome.isLegal && newLegalBalls > 0 && newLegalBalls % 6 === 0;
        const completedOverNumber = overCompleted ? Math.floor(newLegalBalls / 6) : null;

        // Check innings / match completion transitions
        let nextStatus = 'live';
        let nextInnings = currentInnings;
        let nextBattingTeam = state.battingTeam;
        let nextBowlingTeam = state.bowlingTeam;
        let nextLegalBalls = newLegalBalls;
        let nextTotalRuns = newTotalRuns;
        let nextTotalWickets = newTotalWickets;
        let nextTarget = target;
        let transitionEvent = null;

        const inningsEnded = newTotalWickets >= 10 || newLegalBalls >= totalOvers * 6;
        const chaseWon = currentInnings === 2 && target !== null && newTotalRuns >= target;

        if (currentInnings === 1 && inningsEnded) {
          nextTarget = newTotalRuns + 1;
          nextInnings = 2;
          nextBattingTeam = matchRow.away_team;
          nextBowlingTeam = matchRow.home_team;
          nextLegalBalls = 0;
          nextTotalRuns = 0;
          nextTotalWickets = 0;
          transitionEvent = {
            type: 'innings_change',
            matchId,
            matchCycle,
            innings: 2,
            target: nextTarget,
            message: `${matchRow.home_team} scored ${newTotalRuns}/${newTotalWickets}. Target for ${matchRow.away_team}: ${nextTarget}.`,
          };
        } else if (currentInnings === 2 && (chaseWon || inningsEnded)) {
          nextStatus = 'completed';
          if (chaseWon) {
            resultText = `${matchRow.away_team} won by ${10 - newTotalWickets} wickets!`;
          } else if (target !== null && newTotalRuns === target - 1) {
            resultText = 'Match tied!';
          } else {
            const margin = (target - 1) - newTotalRuns;
            resultText = `${matchRow.home_team} won by ${margin} run${margin === 1 ? '' : 's'}!`;
          }
          transitionEvent = {
            type: 'match_completed',
            matchId,
            matchCycle,
            resultText,
            message: `${resultText} Next live match starts shortly.`,
          };
        }

        const updatedMatch = await matchRepository.updateState(
          matchId,
          {
            status: nextStatus,
            matchCycle,
            currentInnings: nextInnings,
            currentOver: oversAsNumber(nextLegalBalls),
            legalBalls: nextLegalBalls,
            totalRuns: nextTotalRuns,
            totalWickets: nextTotalWickets,
            target: nextTarget,
            battingTeam: nextBattingTeam,
            bowlingTeam: nextBowlingTeam,
            resultText,
            lastSeq: nextSeq,
          },
          client
        );

        return {
          ball: serializeBall(insertedRow),
          match: updatedMatch,
          overCompleted,
          completedOverNumber,
          inningsForScoring: currentInnings,
          matchCycle,
          transitionEvent,
          scoreboardMeta: {
            battingTeam: state.battingTeam,
            bowlingTeam: state.bowlingTeam,
            innings: currentInnings,
            totalRuns: newTotalRuns,
            totalWickets: newTotalWickets,
            overs: formatOvers(newLegalBalls),
            legalBalls: newLegalBalls,
          },
        };
      });

      // Step 2 (AFTER DB commit): Immediately broadcast ball over WebSocket / Redis
      if (this.hooks.onBall) {
        this.hooks.onBall(matchId, {
          type: 'ball',
          seq: txResult.ball.seq,
          ball: txResult.ball,
          scoreboard: txResult.scoreboardMeta,
        });
      }

      if (txResult.transitionEvent && this.hooks.onMatchEvent) {
        this.hooks.onMatchEvent(matchId, txResult.transitionEvent);
      }

      // Step 3: Score predictions idempotently if an over just completed
      let scoringPromise = null;
      if (txResult.overCompleted && txResult.completedOverNumber) {
        scoringPromise = predictionService
          .scoreCompletedOver(
            matchId,
            txResult.matchCycle,
            txResult.inningsForScoring,
            txResult.completedOverNumber
          )
          .then((scored) => {
            if (scored && this.hooks.onOverScored) {
              this.hooks.onOverScored(matchId, scored);
            }
            return scored;
          })
          .catch((err) => {
            console.error(`[Simulator:${matchId}] Prediction scoring failed:`, err.message);
            return null;
          });
      }

      // Step 4: Enqueue async AI commentary job (NEVER blocks ball delivery)
      if (this.hooks.onCommentaryNeeded) {
        this.hooks.onCommentaryNeeded(txResult.ball);
      }

      return { ...txResult, scoringPromise };
    } finally {
      this.inFlight.delete(matchId);
    }
  }
}

export const simulatorManager = new MatchSimulatorManager();
