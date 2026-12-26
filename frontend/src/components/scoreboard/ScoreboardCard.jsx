import { Target, Zap } from 'lucide-react';
import { ConnectionBadge } from '../common/StatusBadges';
import { getBallBadgeClass, getBallBadgeLabel, formatStatusLabel } from '../../utils/format';

export function ScoreboardCard({ match, wsStatus, lastBallSeq, onSyncReal, syncingReal = false }) {
  if (!match) return null;

  const isReal = match.source === 'cricapi';
  const currentInningsData = match.innings?.[match.currentInnings - 1] || match.innings?.[0];
  const recentBalls = match.recentBalls?.slice(0, 12) || [];
  const activeBatters = currentInningsData?.activeBatters?.slice(-2) || [];
  const currentBowlerObj = currentInningsData?.bowlers?.find((b) => b.name === match.currentBowler);

  return (
    <section className="card-surface overflow-hidden">
      <div className="px-5 py-3 bg-navy-850 border-b border-navy-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <ConnectionBadge status={wsStatus} />
          <span
            className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border shrink-0 ${
              isReal
                ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                : 'bg-pitch-500/15 border-pitch-500/40 text-pitch-400'
            }`}
          >
            {isReal ? 'REAL' : 'DEMO'}
          </span>
          <span className="text-xs font-medium text-slate-400 truncate">
            {match.format} • {match.venue} • Innings {match.currentInnings}
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-400 font-mono">
          {isReal && onSyncReal && (
            <button
              onClick={onSyncReal}
              disabled={syncingReal}
              className="text-sky-400 hover:text-sky-300 font-sans font-medium disabled:opacity-50"
            >
              {syncingReal ? 'Syncing...' : 'Sync API'}
            </button>
          )}
          <span>{formatStatusLabel(match.status)}</span>
          <span className="text-navy-600">|</span>
          <span>SEQ #{lastBallSeq ?? match.lastSeq ?? 0}</span>
        </div>
      </div>

      <div className="p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-pitch-400">
              <span>{match.battingTeam}</span>
              <span className="text-slate-500">vs</span>
              <span className="text-slate-400">{match.bowlingTeam}</span>
            </div>

            <div className="flex items-baseline gap-3">
              <div className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white tabular-nums">
                {match.totalRuns}/{match.totalWickets}
              </div>
              <div className="text-lg sm:text-xl font-semibold text-slate-300 tabular-nums">
                ({match.overs} <span className="text-sm font-normal text-slate-400">/ {match.totalOvers} ov</span>)
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm text-slate-300">
              <span>
                CRR: <strong className="text-white tabular-nums">{Number(match.runRate || 0).toFixed(2)}</strong>
              </span>
              {match.target != null && (
                <span className="inline-flex items-center gap-1 text-amber-300">
                  <Target className="h-3.5 w-3.5" />
                  Target <strong className="tabular-nums">{match.target}</strong>
                  {match.runsNeeded != null && match.runsNeeded > 0 && (
                    <span className="text-slate-300 ml-1">
                      (need {match.runsNeeded} off {match.ballsRemaining} balls, RRR {match.requiredRunRate ?? '-'})
                    </span>
                  )}
                </span>
              )}
              {match.resultText && (
                <span className="inline-flex items-center gap-1 text-pitch-400 font-semibold">
                  <Zap className="h-3.5 w-3.5" />
                  {match.resultText}
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 lg:w-[440px]">
            <div className="rounded-lg bg-navy-950/70 border border-navy-800 p-3">
              <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-2">Batters</p>
              {activeBatters.length > 0 ? (
                <div className="space-y-1.5">
                  {activeBatters.map((b) => (
                    <div key={b.name} className="flex items-center justify-between text-xs gap-2">
                      <span className={`truncate ${b.name === match.currentBatsman ? 'text-white font-semibold' : 'text-slate-300'}`}>
                        {b.name}
                        {b.name === match.currentBatsman && <span className="text-pitch-400 ml-1">*</span>}
                      </span>
                      <span className="font-mono text-slate-200 tabular-nums shrink-0">
                        {b.runs} <span className="text-slate-500">({b.balls})</span>
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">Waiting for first delivery...</p>
              )}
            </div>

            <div className="rounded-lg bg-navy-950/70 border border-navy-800 p-3">
              <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-2">Bowler</p>
              {currentBowlerObj ? (
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-white truncate">{currentBowlerObj.name}</p>
                  <p className="text-xs font-mono text-slate-300 tabular-nums">
                    {currentBowlerObj.overs} ov • {currentBowlerObj.runs} R • {currentBowlerObj.wickets} W
                  </p>
                  <p className="text-[11px] text-slate-400 tabular-nums">Econ: {currentBowlerObj.economy}</p>
                </div>
              ) : (
                <p className="text-xs text-slate-500">Waiting for first delivery...</p>
              )}
            </div>
          </div>
        </div>

        <div className="mt-5 pt-4 border-t border-navy-800 flex items-center gap-3 overflow-x-auto">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 shrink-0">
            Recent
          </span>
          <div className="flex items-center gap-2">
            {recentBalls.length === 0 ? (
              <span className="text-xs text-slate-500">
                {isReal && !match.ballByBallAvailable
                  ? 'Ball-by-ball feed not enabled on your CricketData.org plan for this match.'
                  : 'No deliveries yet.'}
              </span>
            ) : (
              recentBalls.map((ball) => (
                <div
                  key={ball.seq}
                  title={`Over ${ball.over - 1}.${ball.ball} — ${ball.commentary || ''}`}
                  className={`h-8 min-w-[2rem] px-2 rounded-full border flex items-center justify-center text-xs font-bold font-mono tabular-nums animate-ball-in shrink-0 ${getBallBadgeClass(ball)}`}
                >
                  {getBallBadgeLabel(ball)}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
