import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Activity, AlertCircle, ArrowRight, Bot, Globe, MessageSquare, Radio, RefreshCw, ShieldCheck, Trophy, Zap } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, extractApiError } from '../services/api';
import { LiveDot, LoadingSpinner } from '../components/common/StatusBadges';
import { getBallBadgeClass, getBallBadgeLabel } from '../utils/format';

export function HomePage() {
  const navigate = useNavigate();
  const [matchMode, setMatchMode] = useState('demo'); // 'demo' | 'real'
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Real-world CricketData.org state
  const [realStatus, setRealStatus] = useState(null);
  const [realMatches, setRealMatches] = useState([]);
  const [realQuota, setRealQuota] = useState(null);
  const [realFromCache, setRealFromCache] = useState(false);
  const [realLoading, setRealLoading] = useState(false);
  const [realError, setRealError] = useState('');
  const [importingId, setImportingId] = useState(null);

  const fetchMatches = useCallback(async () => {
    try {
      const { data } = await api.get('/matches');
      setMatches((data.matches || []).filter((m) => (m.source || 'demo') === 'demo'));
      setError('');
    } catch (err) {
      setError(extractApiError(err, 'Unable to load live matches right now.'));
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchRealMatches = useCallback(async () => {
    setRealLoading(true);
    setRealError('');
    try {
      const statusRes = await api.get('/real/status');
      setRealStatus(statusRes.data);
      if (!statusRes.data.configured) {
        setRealMatches([]);
        return;
      }
      const { data } = await api.get('/real/matches');
      setRealMatches(data.matches || []);
      setRealQuota(data.quota || statusRes.data.quota || null);
      setRealFromCache(Boolean(data.fromCache));
    } catch (err) {
      setRealError(extractApiError(err, 'Unable to load real matches from CricketData.org.'));
    } finally {
      setRealLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMatches();
    const timer = setInterval(fetchMatches, 6000);
    return () => clearInterval(timer);
  }, [fetchMatches]);

  useEffect(() => {
    if (matchMode === 'real') {
      fetchRealMatches();
    }
  }, [matchMode, fetchRealMatches]);

  const handleOpenRealMatch = async (externalMatchId) => {
    setImportingId(externalMatchId);
    try {
      const { data } = await api.post(`/real/matches/${externalMatchId}/import`);
      if (data.notices?.length > 0) {
        toast(data.notices[0], { icon: 'ℹ️' });
      }
      navigate(`/match/${data.localMatchId}`);
    } catch (err) {
      toast.error(extractApiError(err, 'Failed to load real match details.'));
    } finally {
      setImportingId(null);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-10">
      <section className="card-surface p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-3 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-pitch-500/15 border border-pitch-500/40 text-pitch-400 text-xs font-semibold">
            <Activity className="h-3.5 w-3.5" />
            Always-Live Real-Time Cricket Engine
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Every ball. Zero missed updates.
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            Follow the continuous live match stream with native WebSocket replay, over-by-over run predictions, AI-moderated fan chat, and database-grounded match Q&amp;A.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link to="/match/demo" className="btn-primary">
              Open Live Match Room
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link to="/signup" className="btn-secondary">
              Create Fan Account
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:w-80 shrink-0">
          {[
            { icon: Zap, label: 'WebSocket Replay', value: 'seq-ordered' },
            { icon: Trophy, label: 'Predictions', value: '10 / 3 / 0 pts' },
            { icon: ShieldCheck, label: 'Moderation', value: 'AI + Rules' },
            { icon: Bot, label: 'Ask the Match', value: 'DB-grounded' },
          ].map((item) => (
            <div key={item.label} className="rounded-lg bg-navy-950 border border-navy-800 p-3.5">
              <item.icon className="h-4 w-4 text-pitch-400 mb-2" />
              <div className="text-xs text-slate-400">{item.label}</div>
              <div className="text-sm font-semibold text-white mt-0.5">{item.value}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center p-1 rounded-xl bg-navy-900 border border-navy-700/80">
            <button
              onClick={() => setMatchMode('demo')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
                matchMode === 'demo'
                  ? 'bg-pitch-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Radio className="h-4 w-4" />
              Demo Matches
            </button>
            <button
              onClick={() => setMatchMode('real')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
                matchMode === 'real'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Globe className="h-4 w-4" />
              Real Matches
            </button>
          </div>

          {matchMode === 'demo' ? (
            <button onClick={fetchMatches} className="inline-flex items-center gap-1.5 text-xs font-medium text-pitch-400 hover:text-pitch-300">
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          ) : (
            <div className="flex items-center gap-3 text-xs text-slate-400">
              {realQuota?.hitsToday != null && realQuota?.hitsLimit != null && (
                <span className="font-mono">
                  API hits: {realQuota.hitsToday}/{realQuota.hitsLimit}
                </span>
              )}
              {realFromCache && (
                <span className="px-2 py-0.5 rounded bg-navy-800 border border-navy-700 text-slate-300">
                  Cached
                </span>
              )}
              <button
                onClick={fetchRealMatches}
                disabled={realLoading}
                className="inline-flex items-center gap-1.5 font-medium text-sky-400 hover:text-sky-300 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${realLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
          )}
        </div>

        {matchMode === 'demo' ? (
          loading ? (
            <LoadingSpinner label="Loading live demo matches..." />
          ) : error ? (
            <div className="card-surface p-6 text-center text-sm text-rose-300 border-rose-500/40">
              {error}
            </div>
          ) : matches.length === 0 ? (
            <div className="card-surface p-8 text-center text-sm text-slate-400">
              No live demo matches found. Make sure the backend simulator and database seed have started.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {matches.map((match) => (
                <Link
                  key={match.id}
                  to={`/match/${match.id}`}
                  className="card-surface p-5 hover:border-pitch-500/50 transition-colors group block"
                >
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <div className="flex items-center gap-2">
                      <LiveDot />
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-pitch-500/15 border border-pitch-500/30 text-pitch-400">
                        DEMO
                      </span>
                      <span className="text-xs text-slate-400 truncate">
                        {match.format} • {match.venue}
                      </span>
                    </div>
                    <span className="text-xs font-mono text-slate-500">ID: {match.id}</span>
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-lg font-bold text-white group-hover:text-pitch-400 transition-colors">
                        {match.battingTeam} <span className="text-slate-500 font-normal">vs</span> {match.bowlingTeam}
                      </p>
                      <p className="text-xs text-slate-400 mt-1">
                        Innings {match.currentInnings} • CRR {Number(match.runRate || 0).toFixed(2)}
                        {match.target != null ? ` • Target ${match.target}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-2xl font-extrabold text-white tabular-nums">
                        {match.totalRuns}/{match.totalWickets}
                      </div>
                      <div className="text-xs text-slate-400 font-mono tabular-nums">
                        ({match.overs} / {match.totalOvers} ov)
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-navy-800 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5 overflow-x-auto">
                      {(match.recentBalls || []).slice(0, 6).map((b) => (
                        <span
                          key={b.seq}
                          className={`h-6 min-w-[1.5rem] px-1.5 rounded-full border flex items-center justify-center text-[11px] font-bold font-mono shrink-0 ${getBallBadgeClass(b)}`}
                        >
                          {getBallBadgeLabel(b)}
                        </span>
                      ))}
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-pitch-400 shrink-0">
                      Enter room
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )
        ) : realLoading ? (
          <LoadingSpinner label="Fetching real-world matches from CricketData.org..." />
        ) : realStatus && !realStatus.configured ? (
          <div className="card-surface p-6 space-y-2 border-amber-500/30">
            <div className="flex items-center gap-2 text-amber-300 font-semibold text-sm">
              <AlertCircle className="h-4 w-4" />
              CricketData.org API Key Required
            </div>
            <p className="text-sm text-slate-300">
              Add <code className="px-1.5 py-0.5 rounded bg-navy-950 font-mono text-xs text-pitch-400">CRICKET_API_KEY</code> to{' '}
              <code className="px-1.5 py-0.5 rounded bg-navy-950 font-mono text-xs">backend/.env</code> and restart the backend to browse live real-world matches. The key stays strictly server-side.
            </p>
            <p className="text-xs text-slate-400">
              Note: CricketData.org free plans allow 100 hits/day. Server caching defaults to 60 seconds to protect your quota.
            </p>
          </div>
        ) : realError ? (
          <div className="card-surface p-6 text-center text-sm text-rose-300 border-rose-500/40 space-y-2">
            <AlertCircle className="h-5 w-5 mx-auto text-rose-400" />
            <p>{realError}</p>
          </div>
        ) : realMatches.length === 0 ? (
          <div className="card-surface p-8 text-center text-sm text-slate-400">
            No current real-world matches returned by CricketData.org right now.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {realMatches.map((match) => (
              <div
                key={match.externalMatchId}
                className="card-surface p-5 hover:border-sky-500/50 transition-colors flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300 shrink-0">
                        REAL
                      </span>
                      <span className="text-xs text-slate-400 truncate">
                        {match.format} • {match.venue}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400 uppercase shrink-0">
                      {match.status}
                    </span>
                  </div>

                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-base font-bold text-white leading-snug">
                        {match.title}
                      </p>
                      <p className="text-xs text-slate-300 mt-1">
                        {match.externalStatus || `${match.homeTeam} vs ${match.awayTeam}`}
                      </p>
                    </div>
                    {match.scores?.length > 0 && (
                      <div className="text-right shrink-0">
                        <div className="text-xl font-extrabold text-white tabular-nums">
                          {match.totalRuns}/{match.totalWickets}
                        </div>
                        <div className="text-xs text-slate-400 font-mono tabular-nums">
                          ({match.overs} ov)
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-navy-800 flex items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-400">
                    {match.bbbEnabled ? 'Ball-by-ball enabled' : 'Scorecard / summary feed'}
                  </span>
                  <button
                    onClick={() => handleOpenRealMatch(match.externalMatchId)}
                    disabled={importingId === match.externalMatchId}
                    className="btn-primary !bg-sky-600 hover:!bg-sky-500 !py-1.5 !px-3 !text-xs"
                  >
                    {importingId === match.externalMatchId ? 'Opening...' : 'Open Match Room'}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="card-surface p-5 space-y-2">
          <Trophy className="h-5 w-5 text-pitch-400" />
          <h3 className="font-semibold text-white">Predict Every Over</h3>
          <p className="text-sm text-slate-400">
            Pick 0-5, 6-10, or 11+ runs before the first ball of the over. Transactional scoring updates the leaderboard live.
          </p>
        </div>
        <div className="card-surface p-5 space-y-2">
          <MessageSquare className="h-5 w-5 text-pitch-400" />
          <h3 className="font-semibold text-white">Moderated Fan Chat</h3>
          <p className="text-sm text-slate-400">
            Celebrate wickets and sixes in real time. Server-side rate limiting and Gemini moderation keep chat clean.
          </p>
        </div>
        <div className="card-surface p-5 space-y-2">
          <Bot className="h-5 w-5 text-pitch-400" />
          <h3 className="font-semibold text-white">Grounded Match AI</h3>
          <p className="text-sm text-slate-400">
            Ask for live scorers, run rates, sixes, or previous over summaries. Every numeric claim is validated against PostgreSQL.
          </p>
        </div>
      </section>
    </div>
  );
}
