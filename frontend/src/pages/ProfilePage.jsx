import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, Shield, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';

export function ProfilePage() {
  const { user, logout } = useAuth();
  const [predictions, setPredictions] = useState([]);

  useEffect(() => {
    if (!user) return;
    api
      .get('/matches/demo/predictions/me')
      .then((res) => setPredictions(res.data.predictions || []))
      .catch(() => {});
  }, [user]);

  if (!user) return null;

  const totalPoints = predictions.reduce((sum, p) => sum + Number(p.points || 0), 0);
  const exactHits = predictions.filter((p) => p.points === 10).length;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="card-surface p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="h-14 w-14 rounded-full bg-pitch-600/20 border border-pitch-500/40 flex items-center justify-center">
            {user.role === 'admin' ? (
              <Shield className="h-7 w-7 text-amber-400" />
            ) : (
              <User className="h-7 w-7 text-pitch-400" />
            )}
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">{user.name}</h1>
            <p className="text-sm text-slate-400">{user.email}</p>
            <span className="mt-1 inline-block text-[11px] font-bold uppercase px-2 py-0.5 rounded bg-navy-800 border border-navy-600 text-slate-300">
              {user.role}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {user.role === 'admin' && (
            <Link to="/admin" className="btn-secondary">
              Admin Console
            </Link>
          )}
          <button onClick={logout} className="btn-secondary">
            Log out
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="card-surface p-5">
          <p className="text-xs uppercase tracking-wider text-slate-400">Predictions Made</p>
          <p className="mt-1 text-2xl font-bold text-white tabular-nums">{predictions.length}</p>
        </div>
        <div className="card-surface p-5">
          <p className="text-xs uppercase tracking-wider text-slate-400">Exact Hits (10 pts)</p>
          <p className="mt-1 text-2xl font-bold text-pitch-400 tabular-nums">{exactHits}</p>
        </div>
        <div className="card-surface p-5 flex items-center justify-between">
          <div>
            <p className="text-xs uppercase tracking-wider text-slate-400">Total Points</p>
            <p className="mt-1 text-2xl font-bold text-white tabular-nums">{totalPoints}</p>
          </div>
          <Award className="h-8 w-8 text-amber-400/70" />
        </div>
      </div>

      <div className="card-surface overflow-hidden">
        <div className="px-5 py-3 bg-navy-850 border-b border-navy-800">
          <h2 className="text-sm font-semibold text-white">Prediction History (Demo Match)</h2>
        </div>
        {predictions.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            No predictions yet.{' '}
            <Link to="/match/demo?tab=predictions" className="text-pitch-400 hover:underline">
              Predict the next over
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-slate-400 border-b border-navy-800">
                  <th className="py-2.5 px-5">Innings / Over</th>
                  <th className="py-2.5 px-3">Pick</th>
                  <th className="py-2.5 px-3">Actual</th>
                  <th className="py-2.5 px-5 text-right">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-800/70">
                {predictions.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 px-5 font-mono text-slate-300">
                      I{p.innings} • Ov {p.over}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-white">{p.bucket}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-300">
                      {p.scored ? `${p.actualBucket} (${p.actualRuns} runs)` : 'Pending'}
                    </td>
                    <td className="py-2.5 px-5 text-right font-mono font-bold text-pitch-400">
                      {p.scored ? `+${p.points}` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
