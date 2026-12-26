import { Medal, RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export function LeaderboardPanel({ leaderboard, onRefresh, loading }) {
  const { user } = useAuth();

  return (
    <div className="card-surface overflow-hidden">
      <div className="px-4 py-3 bg-navy-850 border-b border-navy-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Medal className="h-4 w-4 text-amber-400" />
          <h3 className="text-sm font-semibold text-white">Prediction Leaderboard</h3>
        </div>
        <button
          onClick={onRefresh}
          disabled={loading}
          className="btn-secondary !px-2.5 !py-1 !text-xs"
          title="Refresh leaderboard"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {!leaderboard || leaderboard.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-400">
          No predictions scored yet. Be the first fan on the leaderboard!
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-slate-400 border-b border-navy-800">
                <th className="py-2.5 px-4 w-16">Rank</th>
                <th className="py-2.5 px-3">Fan</th>
                <th className="py-2.5 px-3 text-right">Exact</th>
                <th className="py-2.5 px-3 text-right">Total</th>
                <th className="py-2.5 px-4 text-right">Pts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-800/70">
              {leaderboard.map((entry) => {
                const isMe = user?.id === entry.userId;
                return (
                  <tr
                    key={entry.userId}
                    className={isMe ? 'bg-pitch-500/10' : 'hover:bg-navy-850/50'}
                  >
                    <td className="py-2.5 px-4 font-mono font-bold text-slate-300">
                      #{entry.rank}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-white">
                      {entry.name}
                      {isMe && (
                        <span className="ml-2 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-pitch-500/20 text-pitch-400">
                          You
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-300 tabular-nums">{entry.correctPredictions}</td>
                    <td className="py-2.5 px-3 text-right text-slate-400 tabular-nums">{entry.totalPredictions}</td>
                    <td className="py-2.5 px-4 text-right font-mono font-bold text-pitch-400 tabular-nums">
                      {entry.totalPoints}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
