import { Sparkles } from 'lucide-react';
import { formatOverBall, getBallBadgeClass, getBallBadgeLabel } from '../../utils/format';

export function CommentaryFeed({ balls }) {
  const ordered = [...(balls || [])].sort((a, b) => b.seq - a.seq);

  return (
    <div className="card-surface overflow-hidden">
      <div className="px-4 py-3 bg-navy-850 border-b border-navy-800 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-white">Ball-by-Ball Commentary</h3>
        <span className="text-xs text-slate-400 tabular-nums">{ordered.length} deliveries</span>
      </div>

      {ordered.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-400">
          Waiting for the first delivery to be bowled...
        </div>
      ) : (
        <ul className="divide-y divide-navy-800/80 max-h-[560px] overflow-y-auto">
          {ordered.map((ball) => (
            <li key={ball.seq} className="p-4 flex items-start gap-3 hover:bg-navy-850/50 transition-colors animate-ball-in">
              <div className="flex flex-col items-center gap-1.5 shrink-0 w-12">
                <span className="text-xs font-mono font-semibold text-slate-400 tabular-nums">
                  {formatOverBall(ball)}
                </span>
                <span
                  className={`h-7 min-w-[1.75rem] px-1.5 rounded-full border flex items-center justify-center text-xs font-bold font-mono ${getBallBadgeClass(ball)}`}
                >
                  {getBallBadgeLabel(ball)}
                </span>
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-medium text-slate-300">
                    {ball.bowler} to <strong className="text-white">{ball.batsman}</strong>
                  </span>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono">
                    {ball.commentarySource === 'gemini' && (
                      <span className="inline-flex items-center gap-1 text-pitch-400">
                        <Sparkles className="h-3 w-3" />
                        AI
                      </span>
                    )}
                    <span>#{ball.seq}</span>
                  </div>
                </div>
                <p className="text-sm text-slate-200 leading-relaxed">
                  {ball.commentary || 'Delivery recorded.'}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
