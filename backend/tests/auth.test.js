import request from 'supertest';
import { createApp } from '../src/app.js';
import { setupTestDatabase, teardownTestDatabase } from './testDb.js';
import { env } from '../src/config/env.js';

describe('Authentication & Authorization (M1)', () => {
  let pool;
  let app;

  beforeAll(async () => {
    ({ pool } = await setupTestDatabase());
    app = createApp();
  });

  afterAll(async () => {
    await teardownTestDatabase(pool);
  });

  test('GET /api/health returns exact status ok contract', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  test('POST /api/auth/signup creates fan user, hashes password, and ignores client role', async () => {
    const res = await request(app).post('/api/auth/signup').send({
      name: 'Rohit Fan',
      email: 'fan@example.com',
      password: 'password123',
      role: 'admin', // attempted privilege escalation must be ignored
    });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user).toMatchObject({
      name: 'Rohit Fan',
      email: 'fan@example.com',
      role: 'fan',
    });
    expect(res.body.user.password_hash).toBeUndefined();

    // Verify password is hashed in DB
    const dbUser = await pool.query('SELECT password_hash, role FROM users WHERE email = $1', ['fan@example.com']);
    expect(dbUser.rows[0].role).toBe('fan');
    expect(dbUser.rows[0].password_hash).not.toBe('password123');
    expect(dbUser.rows[0].password_hash.startsWith('$2')).toBe(true);
  });

  test('POST /api/auth/signup rejects duplicate email', async () => {
    const res = await request(app).post('/api/auth/signup').send({
      name: 'Duplicate',
      email: 'fan@example.com',
      password: 'password123',
    });
    expect(res.status).toBe(409);
  });

  test('POST /api/auth/login succeeds with valid credentials and rejects bad password', async () => {
    const ok = await request(app).post('/api/auth/login').send({
      email: 'fan@example.com',
      password: 'password123',
    });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTruthy();
    expect(ok.body.user.email).toBe('fan@example.com');

    const bad = await request(app).post('/api/auth/login').send({
      email: 'fan@example.com',
      password: 'wrong-password',
    });
    expect(bad.status).toBe(401);
  });

  test('Invalid JWT is rejected with 401', async () => {
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer not-a-real-jwt');
    expect(res.status).toBe(401);
  });

  test('Admin endpoint rejects anonymous and fan tokens, allows seeded admin', async () => {
    const anon = await request(app).post('/api/matches/demo/simulate').send({ action: 'status' });
    expect(anon.status).toBe(401);

    const fanLogin = await request(app).post('/api/auth/login').send({
      email: 'fan@example.com',
      password: 'password123',
    });
    const fanAttempt = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanLogin.body.token}`)
      .send({ action: 'status' });
    expect(fanAttempt.status).toBe(403);

    const adminLogin = await request(app).post('/api/auth/login').send({
      email: env.adminEmail,
      password: env.adminPassword,
    });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.user.role).toBe('admin');

    const adminOk = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminLogin.body.token}`)
      .send({ action: 'status' });
    expect(adminOk.status).toBe(200);
    expect(adminOk.body.status.matchId).toBe('demo');
  });
});
