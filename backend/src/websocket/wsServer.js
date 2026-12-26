import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { matchRepository } from '../repositories/matchRepository.js';
import { ballRepository } from '../repositories/ballRepository.js';
import { serializeBall } from '../services/scoreService.js';
import { verifyAuthToken } from '../middleware/auth.js';

const MAX_BUFFERED_AMOUNT = 1024 * 1024; // 1 MB backpressure limit
const HEARTBEAT_INTERVAL_MS = 30000;
const TICKET_TTL_MS = 30000;

export class MatchWebSocketHub {
  constructor() {
    this.wss = null;
    /** @type {Map<string, Set<object>>} */
    this.rooms = new Map();
    /** @type {Map<string, {user: object, expiresAt: number}>} */
    this.tickets = new Map();
    this.heartbeatTimer = null;
  }

  /**
   * Issues a short-lived single-use ticket so browsers never place JWTs in WS query strings.
   */
  issueTicket(user) {
    const ticket = crypto.randomBytes(24).toString('hex');
    this.tickets.set(ticket, {
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      expiresAt: Date.now() + TICKET_TTL_MS,
    });
    // Opportunistic cleanup
    if (this.tickets.size > 500) {
      const now = Date.now();
      for (const [key, val] of this.tickets.entries()) {
        if (val.expiresAt < now) this.tickets.delete(key);
      }
    }
    return ticket;
  }

  consumeTicket(ticket) {
    if (!ticket) return null;
    const entry = this.tickets.get(ticket);
    if (!entry) return null;
    this.tickets.delete(ticket);
    if (entry.expiresAt < Date.now()) return null;
    return entry.user;
  }

  attach(httpServer) {
    this.wss = new WebSocketServer({
      server: httpServer,
      path: '/ws',
      maxPayload: 64 * 1024,
    });

    this.wss.on('connection', (ws, req) => {
      this.#handleConnection(ws, req).catch((err) => {
        console.error('[WS] Connection error:', err.message);
        try {
          ws.close(1011, 'Internal server error');
        } catch {
          // ignore
        }
      });
    });

    this.heartbeatTimer = setInterval(() => {
      if (!this.wss) return;
      for (const ws of this.wss.clients) {
        if (ws.isAlive === false) {
          ws.terminate();
          continue;
        }
        ws.isAlive = false;
        try {
          ws.ping();
        } catch {
          ws.terminate();
        }
      }
    }, HEARTBEAT_INTERVAL_MS);
    if (this.heartbeatTimer.unref) {
      this.heartbeatTimer.unref();
    }

    return this.wss;
  }

  async #handleConnection(ws, req) {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const matchId = (url.searchParams.get('matchId') || '').trim();
    const rawSince = url.searchParams.get('since');
    const sinceSeq = rawSince !== null && rawSince !== '' ? Number.parseInt(rawSince, 10) : null;
    const ticket = url.searchParams.get('ticket');

    if (!matchId) {
      ws.send(JSON.stringify({ type: 'error', message: 'Missing required matchId query parameter' }));
      ws.close(1008, 'Missing matchId');
      return;
    }

    if (sinceSeq !== null && (!Number.isFinite(sinceSeq) || sinceSeq < 0)) {
      ws.send(JSON.stringify({ type: 'error', message: 'Invalid since sequence parameter' }));
      ws.close(1008, 'Invalid since');
      return;
    }

    const match = await matchRepository.findById(matchId);
    if (!match) {
      ws.send(JSON.stringify({ type: 'error', message: `Match not found: ${matchId}` }));
      ws.close(1008, 'Match not found');
      return;
    }

    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    const userFromTicket = this.consumeTicket(ticket);

    // RACE-FREE REPLAY:
    // Step 1: Register subscriber in BUFFERING mode BEFORE querying historical balls.
    const client = {
      ws,
      matchId,
      user: userFromTicket,
      mode: sinceSeq !== null ? 'buffering' : 'live',
      buffer: [],
      seenSeqs: new Set(),
      lastSentSeq: sinceSeq !== null ? sinceSeq : 0,
      hasSince: sinceSeq !== null,
    };

    this.#addClient(matchId, client);

    ws.on('close', () => this.#removeClient(matchId, client));
    ws.on('error', () => this.#removeClient(matchId, client));
    ws.on('message', (data) => this.#handleClientMessage(client, data));

    // Step 2: If client requested replay (`since=<seq>`), fetch & send missed deliveries.
    if (sinceSeq !== null) {
      try {
        // Fetch all missed deliveries with seq > sinceSeq in ascending order
        let cursor = sinceSeq;
        let replayedCount = 0;

        while (ws.readyState === WebSocket.OPEN) {
          const rows = await ballRepository.findSince(matchId, cursor, 500);
          if (rows.length === 0) break;

          for (const row of rows) {
            const ball = serializeBall(row);
            if (!client.seenSeqs.has(ball.seq) && ball.seq > client.lastSentSeq) {
              this.#safeSend(client, {
                type: 'ball',
                seq: ball.seq,
                replayed: true,
                ball,
              });
              client.seenSeqs.add(ball.seq);
              client.lastSentSeq = ball.seq;
              replayedCount += 1;
            }
            cursor = ball.seq;
          }

          if (rows.length < 500) break;
        }

        // Step 3: Flush any live events buffered during the DB replay synchronously in seq order.
        if (ws.readyState === WebSocket.OPEN) {
          const bufferedBalls = [];
          const bufferedOther = [];
          for (const item of client.buffer) {
            if (item.type === 'ball') {
              bufferedBalls.push(item);
            } else {
              bufferedOther.push(item);
            }
          }
          client.buffer = [];

          bufferedBalls.sort((a, b) => a.seq - b.seq);
          for (const evt of bufferedBalls) {
            if (!client.seenSeqs.has(evt.seq) && evt.seq > client.lastSentSeq) {
              this.#safeSend(client, evt);
              client.seenSeqs.add(evt.seq);
              client.lastSentSeq = evt.seq;
            }
          }
          for (const evt of bufferedOther) {
            this.#safeSend(client, evt);
          }

          // Step 4: Switch to live mode.
          client.mode = 'live';
          this.#safeSend(client, {
            type: 'connected',
            matchId,
            authenticated: Boolean(client.user),
            replayedCount,
            lastSeq: client.lastSentSeq,
          });
        }
      } catch (err) {
        console.error('[WS] Replay failed:', err.message);
        client.mode = 'live';
        this.#safeSend(client, { type: 'error', message: 'Failed to replay missed deliveries' });
      }
    } else {
      this.#safeSend(client, {
        type: 'connected',
        matchId,
        authenticated: Boolean(client.user),
        replayedCount: 0,
        lastSeq: Number(match.last_seq || 0),
      });
    }
  }

  #handleClientMessage(client, rawData) {
    let parsed;
    try {
      parsed = JSON.parse(rawData.toString());
    } catch {
      return;
    }

    if (parsed.type === 'ping') {
      this.#safeSend(client, { type: 'pong', ts: Date.now() });
      return;
    }

    // Optional frame-based auth so JWT is never sent in the URL query string
    if (parsed.type === 'auth' && typeof parsed.token === 'string') {
      try {
        const payload = verifyAuthToken(parsed.token);
        client.user = {
          id: payload.sub,
          name: payload.name,
          email: payload.email,
          role: payload.role,
        };
        this.#safeSend(client, { type: 'auth_ok', user: { id: client.user.id, name: client.user.name, role: client.user.role } });
      } catch {
        this.#safeSend(client, { type: 'auth_error', message: 'Invalid or expired token' });
      }
    }
  }

  #addClient(matchId, client) {
    if (!this.rooms.has(matchId)) {
      this.rooms.set(matchId, new Set());
    }
    this.rooms.get(matchId).add(client);
  }

  #removeClient(matchId, client) {
    const room = this.rooms.get(matchId);
    if (!room) return;
    room.delete(client);
    if (room.size === 0) {
      this.rooms.delete(matchId);
    }
  }

  #safeSend(client, payload) {
    if (client.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    // Backpressure protection: skip slow non-essential frames or disconnect stalled clients
    if (client.ws.bufferedAmount > MAX_BUFFERED_AMOUNT) {
      if (payload.type === 'ball') {
        try {
          client.ws.close(1013, 'Slow consumer - reconnect with since=<lastSeq>');
        } catch {
          // ignore
        }
      }
      return false;
    }
    try {
      client.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Broadcasts an event to every subscriber in a match room.
   * Respects buffering state and deduplicates ball events by seq.
   */
  broadcast(matchId, payload) {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return 0;

    let delivered = 0;
    for (const client of room) {
      if (client.mode === 'buffering') {
        client.buffer.push(payload);
        continue;
      }

      if (payload.type === 'ball' && typeof payload.seq === 'number') {
        if (client.seenSeqs.has(payload.seq) || (client.hasSince && payload.seq <= client.lastSentSeq)) {
          continue;
        }
        if (this.#safeSend(client, payload)) {
          client.seenSeqs.add(payload.seq);
          // Cap seenSeqs memory for long-running sessions
          if (client.seenSeqs.size > 1000) {
            const oldest = client.seenSeqs.values().next().value;
            client.seenSeqs.delete(oldest);
          }
          client.lastSentSeq = Math.max(client.lastSentSeq, payload.seq);
          delivered += 1;
        }
      } else {
        if (this.#safeSend(client, payload)) {
          delivered += 1;
        }
      }
    }

    return delivered;
  }

  getStats() {
    let totalClients = 0;
    const rooms = {};
    for (const [matchId, set] of this.rooms.entries()) {
      rooms[matchId] = set.size;
      totalClients += set.size;
    }
    return { totalClients, rooms };
  }

  async close() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.wss) {
      for (const client of this.wss.clients) {
        try {
          client.close(1001, 'Server shutting down');
        } catch {
          client.terminate();
        }
      }
      await new Promise((resolve) => this.wss.close(() => resolve()));
      this.wss = null;
    }
    this.rooms.clear();
    this.tickets.clear();
  }
}

export const wsHub = new MatchWebSocketHub();
