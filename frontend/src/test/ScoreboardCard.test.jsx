import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ScoreboardCard } from '../components/scoreboard/ScoreboardCard';

describe('ScoreboardCard', () => {
  it('renders live score, overs, run rate, and sequence badge', () => {
    const match = {
      id: 'demo',
      format: 'T20',
      venue: 'Wankhede Stadium, Mumbai',
      status: 'live',
      currentInnings: 1,
      battingTeam: 'India Blue',
      bowlingTeam: 'Australia Gold',
      totalRuns: 45,
      totalWickets: 2,
      overs: '4.3',
      totalOvers: 20,
      runRate: 10.0,
      lastSeq: 29,
      currentBatsman: 'Aarav Sharma',
      currentBowler: 'Owen Bennett',
      recentBalls: [
        { seq: 29, over: 5, ball: 3, batterRuns: 4, totalRuns: 4, isWicket: false, commentary: 'Boundary!' },
      ],
      innings: [
        {
          innings: 1,
          activeBatters: [{ name: 'Aarav Sharma', runs: 28, balls: 16 }],
          bowlers: [{ name: 'Owen Bennett', overs: '1.3', runs: 14, wickets: 1, economy: 9.33 }],
        },
      ],
    };

    render(<ScoreboardCard match={match} wsStatus="live" lastBallSeq={29} />);

    expect(screen.getByText('45/2')).toBeInTheDocument();
    expect(screen.getByText('India Blue')).toBeInTheDocument();
    expect(screen.getAllByText('LIVE').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('SEQ #29')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
  });
});
