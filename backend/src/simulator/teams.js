export const TEAM_ROSTERS = {
  'India Blue': {
    batters: [
      'Aarav Sharma',
      'Rohan Verma',
      'Vikram Iyer',
      'Kabir Nair',
      'Devansh Patel',
      'Siddharth Rao',
      'Arjun Mehta',
      'Pranav Kulkarni',
      'Ishaan Desai',
      'Raghav Singh',
      'Nikhil Joshi',
    ],
    bowlers: [
      'Raghav Singh',
      'Nikhil Joshi',
      'Ishaan Desai',
      'Pranav Kulkarni',
      'Arjun Mehta',
    ],
  },
  'Australia Gold': {
    batters: [
      'Liam Carter',
      'Ethan Brooks',
      'Noah Hayes',
      'Jack Mitchell',
      'Oliver Reid',
      'Mason Clarke',
      'Lucas Grant',
      'Henry Turner',
      'Caleb Foster',
      'Dylan Price',
      'Owen Bennett',
    ],
    bowlers: [
      'Owen Bennett',
      'Dylan Price',
      'Caleb Foster',
      'Henry Turner',
      'Lucas Grant',
    ],
  },
};

export function getRoster(teamName) {
  return TEAM_ROSTERS[teamName] || {
    batters: Array.from({ length: 11 }, (_, i) => `${teamName} Batter ${i + 1}`),
    bowlers: Array.from({ length: 5 }, (_, i) => `${teamName} Bowler ${i + 1}`),
  };
}
