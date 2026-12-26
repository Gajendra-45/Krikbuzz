/**
 * Automated end-to-end smoke test for a running Krikbuzz Live backend (local or deployed).
 *
 * Usage:
 *   node backend/scripts/smokeTest.js http://localhost:5000
 *   node backend/scripts/smokeTest.js https://your-backend.onrender.com
 */
import WebSocket from 'ws';

const BASE_URL = (process.argv[2] || 'http://localhost:5000').replace(/\/$/, '');
const WS_URL = BASE_URL.replace(/^http/, 'ws') + '/ws?matchId=demo&since=0';

function assert(cond, msg) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

async function req(path, opts = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

function testWebSocket() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    const received = [];
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('FAIL: WebSocket timed out waiting for connected + ball event'));
    }, 10000);

    ws.on('message', (data) => {
      const msg = JSON.parse(data.toString());
      received.push(msg);
      const hasConnected = received.some((m) => m.type === 'connected');
      const hasBall = received.some((m) => m.type === 'ball' && typeof m.seq === 'number');
      if (hasConnected && hasBall) {
        clearTimeout(timer);
        ws.close();
        resolve(received);
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function run() {
  console.log(`\nRunning Krikbuzz Live smoke test against: ${BASE_URL}\n`);

  // 1. Health
  const health = await req('/api/health');
  assert(health.status === 200 && health.json?.status === 'ok', 'GET /api/health must return {"status":"ok"}');
  console.log('PASS [1/7] GET /api/health -> {"status":"ok"}');

  // 2. Matches & demo match
  const matches = await req('/api/matches');
  assert(matches.status === 200 && Array.isArray(matches.json?.matches), 'GET /api/matches failed');
  assert(matches.json.matches.some((m) => m.id === 'demo'), 'Demo match with id="demo" missing');
  console.log('PASS [2/7] GET /api/matches includes "demo"');

  // 3. Balls REST replay contract
  const balls = await req('/api/matches/demo/balls?since=0');
  assert(balls.status === 200 && Array.isArray(balls.json?.balls), 'GET /api/matches/demo/balls must return { balls: [] }');
  console.log(`PASS [3/7] GET /api/matches/demo/balls?since=0 (${balls.json.balls.length} balls)`);

  // 4. Native WebSocket live + replay
  const wsMsgs = await testWebSocket();
  const ballSeqs = wsMsgs.filter((m) => m.type === 'ball').map((m) => m.seq);
  for (let i = 1; i < ballSeqs.length; i++) {
    assert(ballSeqs[i] > ballSeqs[i - 1], `WS balls out of order or duplicated: ${ballSeqs}`);
  }
  console.log(`PASS [4/7] Native WS ${WS_URL} connected (${ballSeqs.length} ball events, strictly ordered)`);

  // 5. Auth + RBAC check
  const email = `smoke_${Date.now()}@example.com`;
  const signup = await req('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ name: 'Smoke Tester', email, password: 'Password123!', role: 'admin' }),
  });
  assert(signup.status === 201 && signup.json?.user?.role === 'fan', 'Signup must force role="fan"');
  const token = signup.json.token;

  const fanSim = await req('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'status' }),
  });
  assert(fanSim.status === 403, `Fan must get 403 on simulate endpoint, got ${fanSim.status}`);
  console.log('PASS [5/7] Auth signup forced role=fan & simulate returned 403 for fan');

  // 6. Chat moderation
  const goodChat = await req('/api/matches/demo/chat', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: 'Great match everyone!' }),
  });
  assert(goodChat.status === 201, `Approved chat failed with ${goodChat.status}`);

  const badChat = await req('/api/matches/demo/chat', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: 'You are an absolute fucking idiot' }),
  });
  assert(badChat.status === 422, `Blocked chat must return 422, got ${badChat.status}`);
  console.log('PASS [6/7] Chat approved (201) & abusive content blocked (422)');

  // 7. Ask the Match grounding + refusal + real status check
  const refuse = await req('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'What is the weather tomorrow?' }),
  });
  assert(
    refuse.status === 200 && refuse.json?.answer === "I don't have enough match data to answer that question.",
    `Unexpected refusal answer: ${JSON.stringify(refuse.json)}`
  );

  const realStatus = await req('/api/real/status');
  assert(realStatus.status === 200 && !('apiKey' in realStatus.json), 'Real status must never expose API key');
  console.log(`PASS [7/7] Ask the Match refusal OK & /api/real/status OK (configured=${realStatus.json.configured})`);

  console.log('\nAll 7 live smoke checks passed!\n');
}

run().catch((err) => {
  console.error(`\n${err.message}\n`);
  process.exit(1);
});
