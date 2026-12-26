import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { env } from '../src/config/env.js';
import { getPool, closePool } from '../src/database/db.js';
import { runMigrations } from '../migrations/run.js';

const __filename = fileURLToPath(import.meta.url);

export async function seedDatabase(pool = getPool()) {
  await runMigrations(pool);

  // 1. Ensure the required always-live demo match exists with exact ID 'demo'
  await pool.query(
    `INSERT INTO matches (
      id, title, home_team, away_team, venue, format, total_overs,
      status, match_cycle, current_innings, current_over, legal_balls,
      total_runs, total_wickets, batting_team, bowling_team, last_seq
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      'live', 1, 1, 0.0, 0,
      0, 0, $3, $4, 0
    )
    ON CONFLICT (id) DO NOTHING`,
    [
      env.demoMatchId,
      'India Blue vs Australia Gold — Live T20',
      'India Blue',
      'Australia Gold',
      'Wankhede Stadium, Mumbai',
      'T20',
      env.demoTotalOvers,
    ]
  );

  // 2. Securely seed an admin user (never through public signup)
  if (env.adminEmail && env.adminPassword) {
    const existingAdmin = await pool.query(
      'SELECT id FROM users WHERE email = $1',
      [env.adminEmail.toLowerCase()]
    );
    if (existingAdmin.rowCount === 0) {
      const passwordHash = await bcrypt.hash(env.adminPassword, 12);
      await pool.query(
        `INSERT INTO users (id, name, email, password_hash, role)
         VALUES ($1, $2, $3, $4, 'admin')
         ON CONFLICT (email) DO NOTHING`,
        [crypto.randomUUID(), env.adminName, env.adminEmail.toLowerCase(), passwordHash]
      );
      console.log(`[Seed] Admin user created: ${env.adminEmail}`);
    } else {
      console.log(`[Seed] Admin user already exists: ${env.adminEmail}`);
    }
  } else {
    console.log('[Seed] Skipping admin seed (ADMIN_EMAIL or ADMIN_PASSWORD not set).');
  }

  console.log(`[Seed] Demo match ensured with ID: ${env.demoMatchId}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  seedDatabase()
    .then(async () => {
      console.log('[Seed] Complete.');
      await closePool();
    })
    .catch(async (err) => {
      console.error('[Seed] Failed:', err);
      await closePool();
      process.exit(1);
    });
}
