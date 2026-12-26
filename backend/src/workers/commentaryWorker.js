import { generateBallCommentary } from '../ai/commentaryService.js';
import { ballRepository } from '../repositories/ballRepository.js';

/**
 * Asynchronous background queue for generating and persisting AI commentary.
 * Never blocks delivery persistence or immediate WebSocket broadcast.
 */
class CommentaryWorker {
  constructor() {
    this.queue = [];
    this.activeCount = 0;
    this.maxConcurrency = 3;
    this.onCommentaryReady = null;
  }

  setBroadcaster(fn) {
    this.onCommentaryReady = fn;
  }

  enqueue(ball) {
    // Keep queue bounded under burst load so memory stays predictable
    if (this.queue.length >= 200) {
      this.queue.shift();
    }
    this.queue.push(ball);
    this.#drain();
  }

  #drain() {
    while (this.activeCount < this.maxConcurrency && this.queue.length > 0) {
      const ball = this.queue.shift();
      this.activeCount += 1;
      this.#process(ball)
        .catch((err) => {
          console.error('[CommentaryWorker] Error:', err.message);
        })
        .finally(() => {
          this.activeCount -= 1;
          this.#drain();
        });
    }
  }

  async #process(ball) {
    const { commentary, source } = await generateBallCommentary(ball);
    try {
      await ballRepository.updateCommentary(ball.id, commentary, source);
    } catch (err) {
      console.error('[CommentaryWorker] Persist error:', err.message);
    }

    if (this.onCommentaryReady) {
      this.onCommentaryReady(ball.matchId, {
        type: 'commentary',
        seq: ball.seq,
        ballId: ball.id,
        innings: ball.innings,
        over: ball.over,
        ball: ball.ball,
        commentary,
        source,
      });
    }
  }

  getStats() {
    return {
      queued: this.queue.length,
      active: this.activeCount,
    };
  }
}

export const commentaryWorker = new CommentaryWorker();
