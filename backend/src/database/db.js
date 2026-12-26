import pg from 'pg';
import { env } from '../config/env.js';

const { Pool } = pg;

let activePool = null;

export function createPool() {
  const ssl = env.dbSsl || env.databaseUrl.includes('neon.tech')
    ? { rejectUnauthorized: false }
    : false;

  const pool = new Pool({
    connectionString: env.databaseUrl,
    max: env.dbPoolMax,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    ssl,
  });

  pool.on('error', (err) => {
    console.error('[DB] Unexpected idle client error:', err.message);
  });

  return pool;
}

export function getPool() {
  if (!activePool) {
    activePool = createPool();
  }
  return activePool;
}

/**
 * Allows tests to inject an isolated pg-mem or test Pool instance.
 */
export function setPool(pool) {
  activePool = pool;
}

export async function query(text, params = []) {
  return getPool().query(text, params);
}

export async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback errors if connection dropped
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool() {
  if (activePool) {
    const pool = activePool;
    activePool = null;
    await pool.end();
  }
}
