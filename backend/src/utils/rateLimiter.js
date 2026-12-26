import { env } from '../config/env.js';

/**
 * Sliding-window per-user rate limiter for chat messages.
 * Defaults to max 5 messages per 10 seconds per user.
 */
class SlidingWindowRateLimiter {
  constructor(maxRequests, windowMs) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.buckets = new Map();
  }

  check(key, now = Date.now()) {
    const windowStart = now - this.windowMs;
    const timestamps = (this.buckets.get(key) || []).filter((ts) => ts > windowStart);

    if (timestamps.length >= this.maxRequests) {
      const oldest = timestamps[0];
      const retryAfterMs = Math.max(0, oldest + this.windowMs - now);
      this.buckets.set(key, timestamps);
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs,
      };
    }

    timestamps.push(now);
    this.buckets.set(key, timestamps);
    return {
      allowed: true,
      remaining: this.maxRequests - timestamps.length,
      retryAfterMs: 0,
    };
  }

  reset(key) {
    if (key) {
      this.buckets.delete(key);
    } else {
      this.buckets.clear();
    }
  }
}

export const chatRateLimiter = new SlidingWindowRateLimiter(
  env.chatRateLimitMax,
  env.chatRateLimitWindowMs
);

export function createRateLimiter(maxRequests, windowMs) {
  return new SlidingWindowRateLimiter(maxRequests, windowMs);
}
