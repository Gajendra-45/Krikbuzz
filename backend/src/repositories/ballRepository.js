import crypto from 'node:crypto';
import { query } from '../database/db.js';

export const ballRepository = {
  async insertBall(ball, client = null) {
    const runner = client || { query };
    const id = ball.id || crypto.randomUUID();
    const res = await runner.query(
      `INSERT INTO balls (
        id, match_id, match_cycle, seq, innings, over_number, ball_number,
        batsman, non_striker, bowler, batter_runs, extra_runs, extra_type,
        total_runs, is_wicket, wicket_type, dismissed_batsman, is_legal,
        commentary, commentary_source, external_ball_key
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, $10, $11, $12, $13,
        $14, $15, $16, $17, $18,
        $19, $20, $21
      )
      RETURNING *`,
      [
        id,
        ball.matchId,
        ball.matchCycle,
        ball.seq,
        ball.innings,
        ball.overNumber,
        ball.ballNumber,
        ball.batsman,
        ball.nonStriker || null,
        ball.bowler,
        ball.batterRuns,
        ball.extraRuns,
        ball.extraType || null,
        ball.totalRuns,
        Boolean(ball.isWicket),
        ball.wicketType || null,
        ball.dismissedBatsman || null,
        Boolean(ball.isLegal),
        ball.commentary || '',
        ball.commentarySource || 'fallback',
        ball.externalBallKey || null,
      ]
    );
    return res.rows[0];
  },

  async findSince(matchId, sinceSeq = 0, limit = 500) {
    const res = await query(
      `SELECT * FROM balls
       WHERE match_id = $1 AND seq > $2
       ORDER BY seq ASC
       LIMIT $3`,
      [matchId, sinceSeq, limit]
    );
    return res.rows;
  },

  async findByCycle(matchId, matchCycle, client = null) {
    const runner = client || { query };
    const res = await runner.query(
      `SELECT * FROM balls
       WHERE match_id = $1 AND match_cycle = $2
       ORDER BY seq ASC`,
      [matchId, matchCycle]
    );
    return res.rows;
  },

  async findByOver(matchId, matchCycle, innings, overNumber, client = null) {
    const runner = client || { query };
    const res = await runner.query(
      `SELECT * FROM balls
       WHERE match_id = $1 AND match_cycle = $2 AND innings = $3 AND over_number = $4
       ORDER BY seq ASC`,
      [matchId, matchCycle, innings, overNumber]
    );
    return res.rows;
  },

  async getMaxSeq(matchId, client = null) {
    const runner = client || { query };
    const res = await runner.query(
      `SELECT COALESCE(MAX(seq), 0) AS max_seq FROM balls WHERE match_id = $1`,
      [matchId]
    );
    return Number(res.rows[0]?.max_seq || 0);
  },

  async updateCommentary(ballId, commentary, source = 'gemini') {
    const res = await query(
      `UPDATE balls
       SET commentary = $2, commentary_source = $3
       WHERE id = $1
       RETURNING *`,
      [ballId, commentary, source]
    );
    return res.rows[0] || null;
  },

  async findByExternalKey(matchId, externalBallKey, client = null) {
    const runner = client || { query };
    const res = await runner.query(
      `SELECT id FROM balls WHERE match_id = $1 AND external_ball_key = $2`,
      [matchId, externalBallKey]
    );
    return res.rows[0] || null;
  },

  async countByMatch(matchId) {
    const res = await query(
      `SELECT COUNT(*)::int AS total FROM balls WHERE match_id = $1`,
      [matchId]
    );
    return Number(res.rows[0]?.total || 0);
  },
};
