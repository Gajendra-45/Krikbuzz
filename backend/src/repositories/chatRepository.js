import crypto from 'node:crypto';
import { query } from '../database/db.js';

export const chatRepository = {
  async create({ userId, matchId, username, message, moderationStatus = 'approved', moderationReason = null }) {
    const id = crypto.randomUUID();
    const res = await query(
      `INSERT INTO chat_messages (id, user_id, match_id, username, message, moderation_status, moderation_reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, user_id, match_id, username, message, moderation_status, moderation_reason, created_at`,
      [id, userId, matchId, username, message, moderationStatus, moderationReason]
    );
    return res.rows[0];
  },

  async findApprovedByMatch(matchId, limit = 100) {
    const res = await query(
      `SELECT id, user_id, match_id, username, message, moderation_status, created_at
       FROM chat_messages
       WHERE match_id = $1 AND moderation_status = 'approved'
       ORDER BY created_at DESC
       LIMIT $2`,
      [matchId, limit]
    );
    return res.rows.reverse();
  },

  async findRecentForAdmin(matchId = null, limit = 50) {
    if (matchId) {
      const res = await query(
        `SELECT id, user_id, match_id, username, message, moderation_status, moderation_reason, created_at
         FROM chat_messages
         WHERE match_id = $1
         ORDER BY created_at DESC
         LIMIT $2`,
        [matchId, limit]
      );
      return res.rows;
    }
    const res = await query(
      `SELECT id, user_id, match_id, username, message, moderation_status, moderation_reason, created_at
       FROM chat_messages
       ORDER BY created_at DESC
       LIMIT $1`,
      [limit]
    );
    return res.rows;
  },
};
