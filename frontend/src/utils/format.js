export function getBallBadgeLabel(ball) {
  if (!ball) return '';
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return ball.extraRuns > 1 ? `${ball.extraRuns}Wd` : 'Wd';
  if (ball.extraType === 'noball') return ball.batterRuns > 0 ? `${ball.batterRuns}Nb` : 'Nb';
  if (ball.extraType === 'bye') return `${ball.extraRuns}B`;
  if (ball.extraType === 'legbye') return `${ball.extraRuns}Lb`;
  return String(ball.batterRuns ?? ball.totalRuns ?? 0);
}

export function getBallBadgeClass(ball) {
  if (ball?.isWicket) return 'bg-rose-600/20 text-rose-300 border-rose-500/50';
  if (ball?.batterRuns === 6) return 'bg-pitch-500/25 text-pitch-300 border-pitch-400/60';
  if (ball?.batterRuns === 4) return 'bg-sky-500/20 text-sky-300 border-sky-400/50';
  if (ball?.extraType) return 'bg-amber-500/20 text-amber-300 border-amber-400/50';
  if ((ball?.totalRuns ?? 0) === 0) return 'bg-navy-800 text-slate-400 border-navy-600';
  return 'bg-navy-700 text-slate-100 border-navy-600';
}

export function formatTime(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatOverBall(ball) {
  if (!ball) return '0.0';
  return `${Math.max(0, Number(ball.over) - 1)}.${ball.ball}`;
}

export function formatStatusLabel(status) {
  switch (status) {
    case 'live':
      return 'LIVE';
    case 'completed':
      return 'COMPLETED';
    case 'innings_break':
      return 'INNINGS BREAK';
    case 'paused':
      return 'PAUSED';
    default:
      return String(status || 'UPCOMING').toUpperCase();
  }
}
