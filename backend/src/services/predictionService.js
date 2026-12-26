import { withTransaction } from '../database/db.js';
import { matchRepository } from '../repositories/matchRepository.js';
import { ballRepository } from '../repositories/ballRepository.js';
import { predictionRepository } from '../repositories/predictionRepository.js';
import { getBucketForRuns, scorePredictionBucket } from './scoreService.js';
import { AppError } from '../utils/errors.js';

export const predictionService = {
  async submitPrediction({ userId, matchId, innings, over, bucket }) {
    const match = await matchRepository.findById(matchId);
    if (!match) {
      throw new AppError('Match not found', 404, 'MATCH_NOT_FOUND');
    }

    const matchCycle = Number(match.match_cycle || 1);
    const currentInnings = Number(match.current_innings || 1);
    const totalOvers = Number(match.total_overs || 20);

    if (over < 1 || over > totalOvers) {
      throw new AppError(`Over must be between 1 and ${totalOvers}`, 400, 'INVALID_OVER');
    }

    if (innings < currentInnings) {
      throw new AppError(`Innings ${innings} is already completed`, 409, 'INNINGS_COMPLETED');
    }

    // Lock predictions once the over has already started or completed
    const existingResult = await predictionRepository.findOverResult(matchId, matchCycle, innings, over);
    if (existingResult) {
      throw new AppError(`Over ${over} is already completed and locked`, 409, 'OVER_LOCKED');
    }

    const overBalls = await ballRepository.findByOver(matchId, matchCycle, innings, over);
    if (overBalls.length > 0) {
      throw new AppError(`Predictions for innings ${innings}, over ${over} are locked because the over has begun`, 409, 'OVER_LOCKED');
    }

    try {
      const created = await predictionRepository.create({
        userId,
        matchId,
        matchCycle,
        innings,
        overNumber: over,
        bucket,
      });
      return {
        id: created.id,
        userId: created.user_id,
        matchId: created.match_id,
        matchCycle: Number(created.match_cycle),
        innings: Number(created.innings),
        over: Number(created.over_number),
        bucket: created.bucket,
        points: Number(created.points),
        scored: Boolean(created.scored),
        createdAt: created.created_at,
      };
    } catch (err) {
      // PostgreSQL unique violation code 23505
      if (err.code === '23505') {
        throw new AppError('You have already submitted a prediction for this over', 409, 'DUPLICATE_PREDICTION');
      }
      throw err;
    }
  },

  /**
   * Idempotently scores predictions for a completed over inside a DB transaction.
   * Uses `prediction_results` UNIQUE constraint so scoring can never run twice
   * even after a server restart or duplicate trigger.
   */
  async scoreCompletedOver(matchId, matchCycle, innings, overNumber) {
    const scoredSummary = await withTransaction(async (client) => {
      const overBalls = await ballRepository.findByOver(matchId, matchCycle, innings, overNumber, client);
      if (overBalls.length === 0) {
        return null;
      }

      const totalRuns = overBalls.reduce((sum, b) => sum + Number(b.total_runs), 0);
      const actualBucket = getBucketForRuns(totalRuns);

      // Idempotency guard: if already recorded, DO NOT score again
      const insertedResult = await predictionRepository.recordOverResult(
        { matchId, matchCycle, innings, overNumber, totalRuns, actualBucket },
        client
      );
      if (!insertedResult) {
        return null;
      }

      const pendingPredictions = await predictionRepository.findUnscoredForOver(
        matchId,
        matchCycle,
        innings,
        overNumber,
        client
      );

      let scoredCount = 0;
      for (const pred of pendingPredictions) {
        const pts = scorePredictionBucket(pred.bucket, actualBucket);
        await predictionRepository.markPredictionScored(pred.id, pts, client);
        scoredCount += 1;
      }

      return {
        matchId,
        matchCycle,
        innings,
        over: overNumber,
        totalRuns,
        actualBucket,
        scoredCount,
      };
    });

    if (!scoredSummary) {
      return null;
    }

    const leaderboard = await predictionRepository.getLeaderboard(matchId);
    return {
      ...scoredSummary,
      leaderboard,
    };
  },

  async getLeaderboard(matchId) {
    const match = await matchRepository.findById(matchId);
    if (!match) {
      throw new AppError('Match not found', 404, 'MATCH_NOT_FOUND');
    }
    return predictionRepository.getLeaderboard(matchId);
  },

  async getUserPredictions(userId, matchId) {
    const rows = await predictionRepository.findByUserAndMatch(userId, matchId);
    return rows.map((row) => ({
      id: row.id,
      innings: Number(row.innings),
      over: Number(row.over_number),
      matchCycle: Number(row.match_cycle),
      bucket: row.bucket,
      points: Number(row.points),
      scored: Boolean(row.scored),
      actualRuns: row.actual_runs !== null && row.actual_runs !== undefined ? Number(row.actual_runs) : null,
      actualBucket: row.actual_bucket || null,
      createdAt: row.created_at,
    }));
  },
};
