import { newDb } from 'pg-mem';
import { setPool } from '../src/database/db.js';
import { seedDatabase } from '../seeds/seed.js';

/**
 * Creates a fresh isolated PostgreSQL-compatible in-memory database (pg-mem),
 * runs real SQL migrations and seeds the demo match + admin account.
 */
export async function setupTestDatabase() {
  const mem = newDb({ autoCreateForeignKeyIndices: true });
  const pgAdapter = mem.adapters.createPg();
  const pool = new pgAdapter.Pool();

  setPool(pool);
  await seedDatabase(pool);

  return { mem, pool };
}

export async function teardownTestDatabase(pool) {
  setPool(null);
  if (pool && pool.end) {
    await pool.end();
  }
}
