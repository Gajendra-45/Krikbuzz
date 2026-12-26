import crypto from 'node:crypto';
import { query } from '../database/db.js';

export const userRepository = {
  async findByEmail(email) {
    const res = await query(
      `SELECT id, name, email, password_hash, role, created_at, updated_at
       FROM users
       WHERE email = $1`,
      [email.toLowerCase()]
    );
    return res.rows[0] || null;
  },

  async findById(id) {
    const res = await query(
      `SELECT id, name, email, role, created_at, updated_at
       FROM users
       WHERE id = $1`,
      [id]
    );
    return res.rows[0] || null;
  },

  async create({ name, email, passwordHash, role = 'fan' }) {
    const id = crypto.randomUUID();
    const res = await query(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, email, role, created_at, updated_at`,
      [id, name, email.toLowerCase(), passwordHash, role]
    );
    return res.rows[0];
  },

  async listAll() {
    const res = await query(
      `SELECT id, name, email, role, created_at
       FROM users
       ORDER BY created_at DESC
       LIMIT 100`
    );
    return res.rows;
  },

  async count() {
    const res = await query('SELECT COUNT(*)::int AS total FROM users');
    return Number(res.rows[0]?.total || 0);
  },
};
