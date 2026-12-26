import crypto from 'node:crypto';
import { query } from '../database/db.js';

export const predictionRepository = {
  async create({ userId, matchId, matchCycle, innings, overNumber, bucket }) {
    const id = crypto.randomUUID();
    const res = await query(
      `INSERT INTO predictions (id, user_id, match_id, match_cycle, innings, over_number, bucket, points, scored)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 0, FALSE)
       RETURNING *`,
      [id, userId, matchId, matchCycle, innings, overNumber, bucket]
    );
    return res.rows[0];
  },

  async findByUserAndMatch(userId, matchId) {
    const res = await query(
      `SELECT p.*, pr.total_runs AS actual_runs, pr.actual_bucket
       FROM predictions p
       LEFT JOIN prediction_results pr
         ON pr.match_id = p.match_id
        AND pr.match_cycle = p.match_cycle
        AND pr.innings = p.innings
        AND pr.over_number = p.over_number
       WHERE p.user_id = $1 AND p.match_id = $2
       ORDER BY p.created_at DESC
       LIMIT 50`,
      [userId, matchId]
    );
    return res.rows;
  },

  async findUnscoredForOver(matchId, matchCycle, innings, overNumber, client) {
    const res = await client.query(
      `SELECT * FROM predictions
       WHERE match_id = $1 AND match_cycle = $2 AND innings = $3 AND over_number = $4 AND scored = FALSE`,
      [matchId, matchCycle, innings, overNumber]
    );
    return res.rows;
  },

  async recordOverResult({ matchId, matchCycle, innings, overNumber, totalRuns, actualBucket }, client) {
    const existing = await client.query(
      `SELECT id FROM prediction_results
       WHERE match_id = $1 AND match_cycle = $2 AND innings = $3 AND over_number = $4`,
      [matchId, matchCycle, innings, overNumber]
    );
    if (existing.rowCount > 0) {
      return null;
    }
    const id = crypto.randomUUID();
    const res = await client.query(
      `INSERT INTO prediction_results (id, match_id, match_cycle, innings, over_number, total_runs, actual_bucket)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (match_id, match_cycle, innings, over_number) DO NOTHING
       RETURNING *`,
      [id, matchId, matchCycle, innings, overNumber, totalRuns, actualBucket]
    );
    return res.rows[0] || null;
  },

  async findOverResult(matchId, matchCycle, innings, overNumber, client = null) {
    const runner = client || { query };
    const res = await runner.query(
      `SELECT * FROM prediction_results
       WHERE match_id = $1 AND match_cycle = $2 AND innings = $3 AND over_number = $4`,
      [matchId, matchCycle, innings, overNumber]
    );
    return res.rows[0] || null;
  },

  async markPredictionScored(id, points, client) {
    await client.query(
      `UPDATE predictions SET points = $2, scored = TRUE WHERE id = $1`,
      [id, points]
    );
  },

  async getLeaderboard(matchId, limit = 50) {
    const res = await query(
      `SELECT
        u.id AS user_id,
        u.name AS name,
        COALESCE(SUM(p.points), 0)::int AS total_points,
        COUNT(CASE WHEN p.points = 10 THEN 1 END)::int AS correct_predictions,
        COUNT(p.id)::int AS total_predictions
       FROM predictions p
       INNER JOIN users u ON u.id = p.user_id
       WHERE p.match_id = $1
       GROUP BY u.id, u.name
       ORDER BY total_points DESC, correct_predictions DESC, u.name ASC
       LIMIT $2`,
      [matchId, limit]
    );

    return res.rows.map((row, idx) => ({
      rank: idx + 1,
      userId: row.user_id,
      name: row.name,
      totalPoints: Number(row.total_points),
      correctPredictions: Number(row.correct_predictions),
      totalPredictions: Number(row.total_predictions),
    }));
  },
};
