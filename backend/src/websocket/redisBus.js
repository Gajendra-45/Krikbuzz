import Redis from 'ioredis';
import { env } from '../config/env.js';

const CHANNEL_PREFIX = 'krikbuzz:match:';

class EventBus {
  constructor() {
    this.publisher = null;
    this.subscriber = null;
    this.localHandler = null;
    this.enabled = false;
  }

  async init(onMessage) {
    this.localHandler = onMessage;

    if (!env.redisUrl) {
      this.enabled = false;
      return false;
    }

    try {
      this.publisher = new Redis(env.redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 2,
      });
      this.subscriber = new Redis(env.redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 2,
      });

      this.publisher.on('error', (err) => console.error('[Redis Pub] Error:', err.message));
      this.subscriber.on('error', (err) => console.error('[Redis Sub] Error:', err.message));

      await Promise.all([this.publisher.connect(), this.subscriber.connect()]);
      await this.subscriber.psubscribe(`${CHANNEL_PREFIX}*`);

      this.subscriber.on('pmessage', (_pattern, channel, message) => {
        try {
          const matchId = channel.slice(CHANNEL_PREFIX.length);
          const payload = JSON.parse(message);
          if (this.localHandler) {
            this.localHandler(matchId, payload);
          }
        } catch (err) {
          console.error('[Redis Sub] Parse error:', err.message);
        }
      });

      this.enabled = true;
      console.log('[Redis] Pub/Sub connected for multi-instance fan-out.');
      return true;
    } catch (err) {
      console.warn('[Redis] Unavailable, falling back to single-instance broadcast:', err.message);
      this.enabled = false;
      await this.close();
      return false;
    }
  }

  publish(matchId, payload) {
    if (this.enabled && this.publisher) {
      this.publisher
        .publish(`${CHANNEL_PREFIX}${matchId}`, JSON.stringify(payload))
        .catch((err) => {
          console.error('[Redis Pub] Publish failed, delivering locally:', err.message);
          if (this.localHandler) this.localHandler(matchId, payload);
        });
      return;
    }

    if (this.localHandler) {
      this.localHandler(matchId, payload);
    }
  }

  async close() {
    const ops = [];
    if (this.subscriber) {
      ops.push(this.subscriber.quit().catch(() => this.subscriber?.disconnect()));
      this.subscriber = null;
    }
    if (this.publisher) {
      ops.push(this.publisher.quit().catch(() => this.publisher?.disconnect()));
      this.publisher = null;
    }
    this.enabled = false;
    await Promise.all(ops);
  }
}

export const eventBus = new EventBus();
