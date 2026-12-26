import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, CheckCircle2, Trophy } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, extractApiError } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

const BUCKETS = [
  { id: '0-5', label: '0–5 runs', hint: 'Tight over' },
  { id: '6-10', label: '6–10 runs', hint: 'Balanced over' },
  { id: '11+', label: '11+ runs', hint: 'Big over' },
];

export function PredictionPanel({ matchId, match, onPredictionSubmitted }) {
  const { user } = useAuth();
  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [myPredictions, setMyPredictions] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  const nextOver = match?.nextPredictionOver || 1;
  const currentInnings = match?.currentInnings || 1;
  const maxOvers = match?.totalOvers || 20;
  const isOverAvailable = nextOver <= maxOvers && match?.status !== 'completed';

  const alreadyPredicted = myPredictions.some(
    (p) =>
      p.innings === currentInnings &&
      p.over === nextOver &&
      p.matchCycle === (match?.matchCycle || 1)
  );

  const loadMyPredictions = async () => {
    if (!user) {
      setMyPredictions([]);
      return;
    }
    try {
      const { data } = await api.get(`/matches/${matchId}/predictions/me`);
      setMyPredictions(data.predictions || []);
    } catch {
      // silent
    }
  };

  useEffect(() => {
    loadMyPredictions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, matchId, match?.overs]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!user) return;
    setSubmitting(true);
    try {
      await api.post(`/matches/${matchId}/predictions`, {
        innings: currentInnings,
        over: nextOver,
        bucket: selectedBucket,
      });
      toast.success(`Prediction locked: ${selectedBucket} runs in Over ${nextOver}`);
      await loadMyPredictions();
      onPredictionSubmitted?.();
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to submit prediction'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="card-surface p-5">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h3 className="text-base font-semibold text-white flex items-center gap-2">
              <Trophy className="h-4 w-4 text-pitch-400" />
              Over {isOverAvailable ? nextOver : '-'} Prediction
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Innings {currentInnings} • Exact match: <strong className="text-pitch-400">10 pts</strong> • Adjacent: <strong className="text-sky-300">3 pts</strong>
            </p>
          </div>
          {alreadyPredicted ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-pitch-500/15 border border-pitch-500/40 text-pitch-400 text-xs font-semibold">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Submitted
            </span>
          ) : !isOverAvailable ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-navy-800 border border-navy-600 text-slate-400 text-xs font-semibold">
              <Lock className="h-3.5 w-3.5" />
              Locked
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-semibold">
              Open
            </span>
          )}
        </div>

        {!user ? (
          <div className="rounded-lg bg-navy-950 border border-navy-800 p-4 text-center">
            <p className="text-sm text-slate-300 mb-3">Log in to predict upcoming overs and climb the leaderboard.</p>
            <Link to="/login" className="btn-primary">
              Log in to Predict
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-3 gap-2.5">
              {BUCKETS.map((b) => {
                const active = selectedBucket === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    disabled={alreadyPredicted || !isOverAvailable || submitting}
                    onClick={() => setSelectedBucket(b.id)}
                    className={`rounded-lg border p-3 text-center transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
                      active
                        ? 'bg-pitch-600/20 border-pitch-400 text-white'
                        : 'bg-navy-950 border-navy-700 text-slate-300 hover:border-navy-600'
                    }`}
                  >
                    <div className="text-sm font-bold font-mono">{b.id}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{b.hint}</div>
                  </button>
                );
              })}
            </div>

            <button
              type="submit"
              disabled={alreadyPredicted || !isOverAvailable || submitting}
              className="btn-primary w-full"
            >
              {alreadyPredicted
                ? `Prediction locked for Over ${nextOver}`
                : !isOverAvailable
                  ? 'No open over available'
                  : submitting
                    ? 'Submitting...'
                    : `Predict ${selectedBucket} runs for Over ${nextOver}`}
            </button>
          </form>
        )}
      </div>

      {user && (
        <div className="card-surface overflow-hidden">
          <div className="px-4 py-3 bg-navy-850 border-b border-navy-800">
            <h4 className="text-sm font-semibold text-white">Your Predictions</h4>
          </div>
          {myPredictions.length === 0 ? (
            <p className="p-5 text-sm text-slate-400 text-center">You haven&apos;t submitted any predictions yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider text-slate-400 border-b border-navy-800">
                    <th className="py-2 px-4">Inn / Over</th>
                    <th className="py-2 px-3">Pick</th>
                    <th className="py-2 px-3">Actual</th>
                    <th className="py-2 px-4 text-right">Points</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-navy-800/70">
                  {myPredictions.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2 px-4 font-mono text-slate-300">
                        I{p.innings} • Ov {p.over}
                      </td>
                      <td className="py-2 px-3 font-mono font-semibold text-white">{p.bucket}</td>
                      <td className="py-2 px-3 font-mono text-slate-300">
                        {p.scored ? `${p.actualBucket} (${p.actualRuns})` : 'Pending'}
                      </td>
                      <td className="py-2 px-4 text-right font-mono font-bold tabular-nums">
                        {p.scored ? (
                          <span className={p.points === 10 ? 'text-pitch-400' : p.points === 3 ? 'text-sky-300' : 'text-slate-500'}>
                            +{p.points}
                          </span>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
