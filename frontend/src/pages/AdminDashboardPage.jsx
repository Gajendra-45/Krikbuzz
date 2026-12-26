import { useCallback, useEffect, useState } from 'react';
import { Play, RefreshCw, Shield, Square, StepForward, Users, Wifi } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, extractApiError } from '../services/api';
import { LoadingSpinner } from '../components/common/StatusBadges';
import { formatTime } from '../utils/format';

export function AdminDashboardPage() {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState('');

  const loadOverview = useCallback(async () => {
    try {
      const { data } = await api.get('/admin/overview');
      setOverview(data);
      setError('');
    } catch (err) {
      setError(extractApiError(err, 'Failed to load admin overview.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
    const timer = setInterval(loadOverview, 5000);
    return () => clearInterval(timer);
  }, [loadOverview]);

  const controlSimulator = async (matchId, action) => {
    setActing(true);
    try {
      const { data } = await api.post(`/matches/${matchId}/simulate`, { action });
      toast.success(data.message || `Simulator action "${action}" completed`);
      await loadOverview();
    } catch (err) {
      toast.error(extractApiError(err, `Action "${action}" failed`));
    } finally {
      setActing(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-12">
        <LoadingSpinner label="Loading admin console..." />
      </div>
    );
  }

  if (error || !overview) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <div className="card-surface p-6 text-center text-rose-300 border-rose-500/40">
          {error || 'Unable to load admin data.'}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center">
            <Shield className="h-5 w-5 text-amber-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Admin Control Dashboard</h1>
            <p className="text-xs text-slate-400">Simulator controls, WebSocket health, users, and moderation logs</p>
          </div>
        </div>
        <button onClick={loadOverview} className="btn-secondary">
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="card-surface p-4">
          <p className="text-xs uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5" /> Registered Users
          </p>
          <p className="mt-1 text-2xl font-bold text-white tabular-nums">{overview.stats.totalUsers}</p>
        </div>
        <div className="card-surface p-4">
          <p className="text-xs uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Wifi className="h-3.5 w-3.5 text-pitch-400" /> Active WS Clients
          </p>
          <p className="mt-1 text-2xl font-bold text-pitch-400 tabular-nums">
            {overview.stats.wsClients?.totalClients ?? 0}
          </p>
        </div>
        <div className="card-surface p-4">
          <p className="text-xs uppercase tracking-wider text-slate-400">Commentary Queue</p>
          <p className="mt-1 text-2xl font-bold text-white tabular-nums">
            {overview.stats.commentaryQueue?.queued ?? 0}
            <span className="text-xs text-slate-400 font-normal ml-1">
              ({overview.stats.commentaryQueue?.active ?? 0} active)
            </span>
          </p>
        </div>
        <div className="card-surface p-4">
          <p className="text-xs uppercase tracking-wider text-slate-400">Redis Pub/Sub</p>
          <p className="mt-1 text-lg font-bold text-white">
            {overview.stats.redisEnabled ? 'Connected' : 'Single-instance'}
          </p>
        </div>
      </div>

      <div className="card-surface overflow-hidden">
        <div className="px-5 py-3 bg-navy-850 border-b border-navy-800">
          <h2 className="text-sm font-semibold text-white">Match Simulators</h2>
        </div>
        <div className="divide-y divide-navy-800">
          {overview.matches.map((m) => (
            <div key={m.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5">
                  <span className="font-semibold text-white">{m.title}</span>
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                      m.simulator.running
                        ? 'bg-pitch-500/20 text-pitch-400 border border-pitch-500/40'
                        : 'bg-navy-800 text-slate-400 border border-navy-600'
                    }`}
                  >
                    {m.simulator.running ? 'RUNNING' : 'STOPPED'}
                  </span>
                </div>
                <p className="text-xs text-slate-400 font-mono">
                  ID: {m.id} • Cycle {m.matchCycle} • Innings {m.currentInnings} • {m.totalRuns}/{m.totalWickets} ({m.currentOver} ov) • Seq #{m.lastSeq} • {m.totalBallsPersisted} balls stored
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => controlSimulator(m.id, 'step')}
                  disabled={acting}
                  className="btn-secondary !py-1.5 !text-xs"
                >
                  <StepForward className="h-3.5 w-3.5" />
                  Step 1 Ball
                </button>
                {m.simulator.running ? (
                  <button
                    onClick={() => controlSimulator(m.id, 'stop')}
                    disabled={acting}
                    className="btn-secondary !py-1.5 !text-xs !text-rose-300"
                  >
                    <Square className="h-3.5 w-3.5" />
                    Stop
                  </button>
                ) : (
                  <button
                    onClick={() => controlSimulator(m.id, 'start')}
                    disabled={acting}
                    className="btn-primary !py-1.5 !text-xs"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Start
                  </button>
                )}
                <button
                  onClick={() => controlSimulator(m.id, 'restart')}
                  disabled={acting}
                  className="btn-secondary !py-1.5 !text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Restart
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="card-surface overflow-hidden">
          <div className="px-5 py-3 bg-navy-850 border-b border-navy-800">
            <h2 className="text-sm font-semibold text-white">Recent Chat &amp; Moderation Log</h2>
          </div>
          <div className="max-h-96 overflow-y-auto divide-y divide-navy-800/70">
            {overview.recentChat.length === 0 ? (
              <p className="p-6 text-sm text-slate-400 text-center">No chat messages logged yet.</p>
            ) : (
              overview.recentChat.map((c) => (
                <div key={c.id} className="p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-white">
                      {c.username}{' '}
                      <span className="text-slate-500 font-normal">({c.matchId})</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                          c.moderationStatus === 'blocked'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-pitch-500/20 text-pitch-400'
                        }`}
                      >
                        {c.moderationStatus}
                      </span>
                      <span className="text-slate-500">{formatTime(c.createdAt)}</span>
                    </div>
                  </div>
                  <p className="text-sm text-slate-300">{c.text}</p>
                  {c.moderationReason && (
                    <p className="text-[11px] text-rose-300">Reason: {c.moderationReason}</p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="card-surface overflow-hidden">
          <div className="px-5 py-3 bg-navy-850 border-b border-navy-800">
            <h2 className="text-sm font-semibold text-white">Users</h2>
          </div>
          <div className="max-h-96 overflow-y-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wider text-slate-400 border-b border-navy-800">
                  <th className="py-2.5 px-4">Name</th>
                  <th className="py-2.5 px-3">Email</th>
                  <th className="py-2.5 px-4 text-right">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-800/70">
                {overview.users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 px-4 font-medium text-white">{u.name}</td>
                    <td className="py-2.5 px-3 text-slate-400 text-xs">{u.email}</td>
                    <td className="py-2.5 px-4 text-right">
                      <span
                        className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                          u.role === 'admin'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-navy-800 text-slate-300'
                        }`}
                      >
                        {u.role}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
