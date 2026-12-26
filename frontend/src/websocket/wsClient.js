import { getWsBaseUrl } from '../services/api';

/**
 * Native Browser WebSocket client with:
 * - Sequence tracking (`lastSeq`)
 * - Automatic reconnection with exponential backoff using `?matchId=<id>&since=<lastSeq>`
 * - Deduplication by sequence number
 * - Optional short-lived single-use ticket authentication
 */
export class KrikbuzzWebSocketClient {
  constructor({ matchId, initialSeq = 0, getTicket = null, onEvent, onStatus }) {
    this.matchId = matchId;
    this.lastSeq = initialSeq;
    this.getTicket = getTicket;
    this.onEvent = onEvent;
    this.onStatus = onStatus;

    this.ws = null;
    this.closedManually = false;
    this.reconnectAttempt = 0;
    this.reconnectTimer = null;
    this.seenSeqs = new Set();
    this.pingTimer = null;
  }

  setLastSeq(seq) {
    if (typeof seq === 'number' && seq > this.lastSeq) {
      this.lastSeq = seq;
    }
  }

  async connect() {
    if (this.closedManually) return;
    this.onStatus?.(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');

    let ticket = null;
    if (this.getTicket) {
      try {
        ticket = await this.getTicket();
      } catch {
        ticket = null;
      }
    }

    if (this.closedManually) return;

    const params = new URLSearchParams({
      matchId: this.matchId,
      since: String(this.lastSeq),
    });
    if (ticket) {
      params.set('ticket', ticket);
    }

    const url = `${getWsBaseUrl()}?${params.toString()}`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempt = 0;
      this.onStatus?.('live');
      this.#startKeepAlive();
    };

    ws.onmessage = (event) => {
      let data;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }

      if (data.type === 'ball' && typeof data.seq === 'number') {
        if (this.seenSeqs.has(data.seq)) {
          return;
        }
        this.seenSeqs.add(data.seq);
        if (this.seenSeqs.size > 1500) {
          const oldest = this.seenSeqs.values().next().value;
          this.seenSeqs.delete(oldest);
        }
        if (data.seq > this.lastSeq) {
          this.lastSeq = data.seq;
        }
      }

      if (data.type === 'connected' && typeof data.lastSeq === 'number') {
        this.setLastSeq(data.lastSeq);
      }

      this.onEvent?.(data);
    };

    ws.onerror = () => {
      // handled cleanly in onclose
    };

    ws.onclose = () => {
      this.#stopKeepAlive();
      if (this.closedManually) {
        this.onStatus?.('offline');
        return;
      }
      this.#scheduleReconnect();
    };
  }

  #startKeepAlive() {
    this.#stopKeepAlive();
    this.pingTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ping' }));
      }
    }, 25000);
  }

  #stopKeepAlive() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  #scheduleReconnect() {
    this.onStatus?.('reconnecting');
    const delay = Math.min(10000, 1000 * Math.pow(1.6, this.reconnectAttempt));
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.connect();
    }, delay);
  }

  disconnect() {
    this.closedManually = true;
    this.#stopKeepAlive();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disconnect');
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.onStatus?.('offline');
  }
}
