import { query } from '../database/db.js';

export const matchRepository = {
  async findAll() {
    const res = await query(
      `SELECT * FROM matches ORDER BY id ASC`
    );
    return res.rows;
  },

  async findBySource(source) {
    const res = await query(
      `SELECT * FROM matches WHERE source = $1 ORDER BY updated_at DESC`,
      [source]
    );
    return res.rows;
  },

  async findById(id, client = null) {
    const runner = client || { query };
    const res = await runner.query(
      `SELECT * FROM matches WHERE id = $1`,
      [id]
    );
    return res.rows[0] || null;
  },

  async upsertRealMatch(match, client = null) {
    const runner = client || { query };
    const existing = await this.findById(match.id, runner);
    if (!existing) {
      const res = await runner.query(
        `INSERT INTO matches (
          id, title, home_team, away_team, venue, format, total_overs,
          status, match_cycle, current_innings, current_over, legal_balls,
          total_runs, total_wickets, target, batting_team, bowling_team,
          result_text, last_seq, source, external_match_id, external_status,
          match_date, toss_info, bbb_enabled, scorecard_json, last_synced_at, sync_error
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          $8, 1, $9, $10, $11,
          $12, $13, $14, $15, $16,
          $17, 0, 'cricapi', $18, $19,
          $20, $21, $22, $23, NOW(), $24
        )
        RETURNING *`,
        [
          match.id,
          match.title,
          match.homeTeam,
          match.awayTeam,
          match.venue,
          match.format,
          match.totalOvers,
          match.status,
          match.currentInnings,
          Number(match.overs) || 0,
          match.legalBalls || 0,
          match.totalRuns || 0,
          match.totalWickets || 0,
          match.target ?? null,
          match.battingTeam,
          match.bowlingTeam,
          match.resultText ?? null,
          match.externalMatchId,
          match.externalStatus || '',
          match.matchDate ? new Date(match.matchDate) : null,
          match.tossInfo ?? null,
          Boolean(match.bbbEnabled),
          match.scorecardJson ?? null,
          match.syncError ?? null,
        ]
      );
      return res.rows[0];
    }

    // Never allow upsertRealMatch to overwrite the demo match
    if (existing.source === 'demo') {
      throw new Error('Refusing to overwrite demo match with external API data');
    }

    const res = await runner.query(
      `UPDATE matches SET
        title = $2,
        home_team = $3,
        away_team = $4,
        venue = $5,
        format = $6,
        total_overs = $7,
        status = $8,
        current_innings = $9,
        current_over = $10,
        legal_balls = $11,
        total_runs = $12,
        total_wickets = $13,
        target = $14,
        batting_team = $15,
        bowling_team = $16,
        result_text = $17,
        external_status = $18,
        toss_info = COALESCE($19, toss_info),
        bbb_enabled = $20,
        scorecard_json = COALESCE($21, scorecard_json),
        last_synced_at = NOW(),
        sync_error = $22,
        updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        match.id,
        match.title,
        match.homeTeam,
        match.awayTeam,
        match.venue,
        match.format,
        match.totalOvers,
        match.status,
        match.currentInnings,
        Number(match.overs) || 0,
        match.legalBalls || 0,
        match.totalRuns || 0,
        match.totalWickets || 0,
        match.target ?? null,
        match.battingTeam,
        match.bowlingTeam,
        match.resultText ?? null,
        match.externalStatus || '',
        match.tossInfo ?? null,
        Boolean(match.bbbEnabled),
        match.scorecardJson ?? null,
        match.syncError ?? null,
      ]
    );
    return res.rows[0];
  },

  async setSyncError(id, errorMessage) {
    await query(
      `UPDATE matches SET sync_error = $2, updated_at = NOW() WHERE id = $1 AND source = 'cricapi'`,
      [id, errorMessage]
    );
  },

  async updateState(id, fields, client = null) {
    const runner = client || { query };
    const res = await runner.query(
      `UPDATE matches SET
        status = COALESCE($2, status),
        match_cycle = COALESCE($3, match_cycle),
        current_innings = COALESCE($4, current_innings),
        current_over = COALESCE($5, current_over),
        legal_balls = COALESCE($6, legal_balls),
        total_runs = COALESCE($7, total_runs),
        total_wickets = COALESCE($8, total_wickets),
        target = $9,
        batting_team = COALESCE($10, batting_team),
        bowling_team = COALESCE($11, bowling_team),
        result_text = $12,
        last_seq = COALESCE($13, last_seq),
        updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        fields.status ?? null,
        fields.matchCycle ?? null,
        fields.currentInnings ?? null,
        fields.currentOver ?? null,
        fields.legalBalls ?? null,
        fields.totalRuns ?? null,
        fields.totalWickets ?? null,
        fields.target !== undefined ? fields.target : null,
        fields.battingTeam ?? null,
        fields.bowlingTeam ?? null,
        fields.resultText !== undefined ? fields.resultText : null,
        fields.lastSeq ?? null,
      ]
    );
    return res.rows[0] || null;
  },
};
