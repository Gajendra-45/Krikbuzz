import {
  formatOvers,
  calculateRunRate,
  computeInningsSummary,
  getBucketForRuns,
  scorePredictionBucket,
} from '../src/services/scoreService.js';
import { simulatorManager } from '../src/simulator/matchSimulator.js';
import { setupTestDatabase, teardownTestDatabase } from './testDb.js';
import { ballRepository } from '../src/repositories/ballRepository.js';
import { matchRepository } from '../src/repositories/matchRepository.js';

describe('Score Calculation Service & Match Simulator (M2)', () => {
  test('formatOvers counts legal balls only', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(18)).toBe('3.0');
    expect(formatOvers(20)).toBe('3.2');
  });

  test('calculateRunRate computes runs / (legalBalls / 6)', () => {
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(30, 18)).toBe(10);
    expect(calculateRunRate(25, 20)).toBe(7.5);
  });

  test('prediction bucket helpers score exact (10), adjacent (3), non-adjacent (0)', () => {
    expect(getBucketForRuns(0)).toBe('0-5');
    expect(getBucketForRuns(5)).toBe('0-5');
    expect(getBucketForRuns(6)).toBe('6-10');
    expect(getBucketForRuns(10)).toBe('6-10');
    expect(getBucketForRuns(11)).toBe('11+');

    expect(scorePredictionBucket('6-10', '6-10')).toBe(10);
    expect(scorePredictionBucket('0-5', '6-10')).toBe(3);
    expect(scorePredictionBucket('11+', '6-10')).toBe(3);
    expect(scorePredictionBucket('0-5', '11+')).toBe(0);
    expect(scorePredictionBucket('11+', '0-5')).toBe(0);
  });

  test('computeInningsSummary separates batter runs from extras and excludes wides/no-balls from legal count', () => {
    const balls = [
      { innings: 1, over_number: 1, ball_number: 1, batsman: 'A', bowler: 'X', batter_runs: 4, extra_runs: 0, extra_type: null, total_runs: 4, is_wicket: false, is_legal: true },
      { innings: 1, over_number: 1, ball_number: 2, batsman: 'A', bowler: 'X', batter_runs: 0, extra_runs: 1, extra_type: 'wide', total_runs: 1, is_wicket: false, is_legal: false },
      { innings: 1, over_number: 1, ball_number: 2, batsman: 'A', bowler: 'X', batter_runs: 2, extra_runs: 1, extra_type: 'noball', total_runs: 3, is_wicket: false, is_legal: false },
      { innings: 1, over_number: 1, ball_number: 2, batsman: 'A', bowler: 'X', batter_runs: 0, extra_runs: 0, extra_type: null, total_runs: 0, is_wicket: true, wicket_type: 'bowled', dismissed_batsman: 'A', is_legal: true },
    ];
    const summary = computeInningsSummary(balls, 'India Blue', 'Australia Gold', 1);
    expect(summary.totalRuns).toBe(8);
    expect(summary.totalWickets).toBe(1);
    expect(summary.legalBalls).toBe(2);
    expect(summary.overs).toBe('0.2');
    expect(summary.extras.wides).toBe(1);
    expect(summary.extras.noBalls).toBe(1);
    expect(summary.batters[0].runs).toBe(6);
    expect(summary.batters[0].balls).toBe(3); // wide not faced, no-ball + 2 legal deliveries = 3
  });

  describe('Persistent Simulator transitions', () => {
    let pool;

    beforeAll(async () => {
      ({ pool } = await setupTestDatabase());
      // Use a short 1-over match for fast deterministic innings transition verification
      await pool.query("UPDATE matches SET total_overs = 1 WHERE id = 'demo'");
    });

    afterAll(async () => {
      simulatorManager.stopAll();
      await teardownTestDatabase(pool);
    });

    test('handles wide, no-ball, wicket, monotonic seq, and innings transition accurately', async () => {
      const r1 = await simulatorManager.generateNextBall('demo', {
        batterRuns: 0, extraRuns: 1, extraType: 'wide', totalRuns: 1, isWicket: false, wicketType: null, isLegal: false,
      });
      expect(r1.ball.seq).toBe(1);
      expect(r1.scoreboardMeta.legalBalls).toBe(0);
      expect(r1.scoreboardMeta.totalRuns).toBe(1);

      const r2 = await simulatorManager.generateNextBall('demo', {
        batterRuns: 4, extraRuns: 1, extraType: 'noball', totalRuns: 5, isWicket: false, wicketType: null, isLegal: false,
      });
      expect(r2.ball.seq).toBe(2);
      expect(r2.scoreboardMeta.legalBalls).toBe(0);
      expect(r2.scoreboardMeta.totalRuns).toBe(6);

      // 6 legal deliveries complete 1-over innings 1 -> transition to innings 2
      for (let i = 0; i < 5; i++) {
        await simulatorManager.generateNextBall('demo', {
          batterRuns: 1, extraRuns: 0, extraType: null, totalRuns: 1, isWicket: false, wicketType: null, isLegal: true,
        });
      }
      const rLast = await simulatorManager.generateNextBall('demo', {
        batterRuns: 0, extraRuns: 0, extraType: null, totalRuns: 0, isWicket: true, wicketType: 'caught', isLegal: true,
      });
      if (rLast.scoringPromise) {
        await rLast.scoringPromise;
      }

      expect(rLast.ball.seq).toBe(8);
      expect(rLast.overCompleted).toBe(true);
      expect(rLast.transitionEvent?.type).toBe('innings_change');

      const matchAfter = await matchRepository.findById('demo');
      expect(Number(matchAfter.current_innings)).toBe(2);
      expect(Number(matchAfter.target)).toBe(12); // 1 + 5 + 5 + 0 = 11 => target 12

      const allBalls = await ballRepository.findSince('demo', 0, 50);
      expect(allBalls.map((b) => Number(b.seq))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    });
  });
});
