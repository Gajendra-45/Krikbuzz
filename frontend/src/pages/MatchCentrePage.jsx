import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { BarChart3, Bot, MessageSquare, Radio, Trophy } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, extractApiError } from '../services/api';
import { KrikbuzzWebSocketClient } from '../websocket/wsClient';
import { useAuth } from '../context/AuthContext';
import { ScoreboardCard } from '../components/scoreboard/ScoreboardCard';
import { CommentaryFeed } from '../components/commentary/CommentaryFeed';
import { MatchStatsPanel } from '../components/scoreboard/MatchStatsPanel';
import { PredictionPanel } from '../components/predictions/PredictionPanel';
import { LeaderboardPanel } from '../components/leaderboard/LeaderboardPanel';
import { FanChatPanel } from '../components/chat/FanChatPanel';
import { AskMatchPanel } from '../components/assistant/AskMatchPanel';
import { LoadingSpinner } from '../components/common/StatusBadges';

const TABS = [
  { id: 'commentary', label: 'Commentary', icon: Radio },
  { id: 'stats', label: 'Scorecard & Stats', icon: BarChart3 },
  { id: 'predictions', label: 'Predictions & Board', icon: Trophy },
  { id: 'chat', label: 'Fan Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask the Match', icon: Bot },
];

export function MatchCentrePage() {
  const { id: matchId = 'demo' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') || 'commentary';
  const { getWsTicket } = useAuth();

  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [wsStatus, setWsStatus] = useState('connecting');
  const [lastBallSeq, setLastBallSeq] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingBoard, setLoadingBoard] = useState(false);
  const [syncingReal, setSyncingReal] = useState(false);
  const [error, setError] = useState('');

  const wsRef = useRef(null);
  const refreshTimerRef = useRef(null);

  const loadMatchState = useCallback(async () => {
    try {
      const { data } = await api.get(`/matches/${matchId}`);
      setMatch(data.match);
      if (typeof data.match?.lastSeq === 'number') {
        setLastBallSeq((prev) => Math.max(prev, data.match.lastSeq));
      }
      setError('');
      return data.match;
    } catch (err) {
      setError(extractApiError(err, 'Failed to load match details.'));
      return null;
    }
  }, [matchId]);

  const scheduleMatchRefresh = useCallback(() => {
    if (refreshTimerRef.current) return;
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      loadMatchState();
    }, 250);
  }, [loadMatchState]);

  const loadLeaderboard = useCallback(async () => {
    setLoadingBoard(true);
    try {
      const { data } = await api.get(`/matches/${matchId}/leaderboard`);
      setLeaderboard(data.leaderboard || []);
    } catch {
      // silent
    } finally {
      setLoadingBoard(false);
    }
  }, [matchId]);

  useEffect(() => {
    let active = true;

    const bootstrap = async () => {
      setLoading(true);
      try {
        const [matchData, ballsRes, chatRes, boardRes] = await Promise.all([
          loadMatchState(),
          api.get(`/matches/${matchId}/balls?since=0`),
          api.get(`/matches/${matchId}/chat`),
          api.get(`/matches/${matchId}/leaderboard`),
        ]);

        if (!active) return;

        const initialBalls = ballsRes.data?.balls || [];
        setBalls(initialBalls);
        setChatMessages(chatRes.data?.messages || []);
        setLeaderboard(boardRes.data?.leaderboard || []);

        const maxBallSeq = initialBalls.length > 0
          ? initialBalls[initialBalls.length - 1].seq
          : matchData?.lastSeq || 0;
        setLastBallSeq(maxBallSeq);

        // Connect native WebSocket with exact seq tracking for race-free replay
        const client = new KrikbuzzWebSocketClient({
          matchId,
          initialSeq: maxBallSeq,
          getTicket: getWsTicket,
          onStatus: (status) => {
            if (active) setWsStatus(status);
          },
          onEvent: (evt) => {
            if (!active) return;

            if (evt.type === 'ball' && evt.ball) {
              setLastBallSeq((prev) => Math.max(prev, evt.seq));
              setBalls((prev) => {
                if (prev.some((b) => b.seq === evt.ball.seq)) return prev;
                const next = [...prev, evt.ball];
                return next.slice(-500);
              });
              scheduleMatchRefresh();
              return;
            }

            if (evt.type === 'commentary' && typeof evt.seq === 'number') {
              setBalls((prev) =>
                prev.map((b) =>
                  b.seq === evt.seq
                    ? { ...b, commentary: evt.commentary, commentarySource: evt.source }
                    : b
                )
              );
              return;
            }

            if (evt.type === 'chat' && evt.message) {
              setChatMessages((prev) => {
                if (prev.some((m) => m.id === evt.message.id)) return prev;
                return [...prev, evt.message].slice(-120);
              });
              return;
            }

            if (evt.type === 'leaderboard' && Array.isArray(evt.leaderboard)) {
              setLeaderboard(evt.leaderboard);
              toast.success(`Over ${evt.over} scored (${evt.actualBucket} runs)!`);
              return;
            }

            if (evt.type === 'match_update' && evt.match) {
              setMatch(evt.match);
              return;
            }

            if (evt.type === 'innings_change' || evt.type === 'match_completed') {
              toast(evt.message, { icon: '🏏' });
              scheduleMatchRefresh();
              return;
            }

            if (evt.type === 'connected' && evt.replayedCount > 0) {
              toast.success(`Replayed ${evt.replayedCount} missed ball${evt.replayedCount === 1 ? '' : 's'}`);
            }
          },
        });

        wsRef.current = client;
        client.connect();
      } catch (err) {
        if (active) setError(extractApiError(err, 'Failed to initialize match room.'));
      } finally {
        if (active) setLoading(false);
      }
    };

    bootstrap();

    return () => {
      active = false;
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
      wsRef.current?.disconnect();
      wsRef.current = null;
    };
  }, [matchId, getWsTicket, loadMatchState, scheduleMatchRefresh]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-12">
        <LoadingSpinner label="Connecting to live match feed..." />
      </div>
    );
  }

  if (error || !match) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <div className="card-surface p-6 text-center text-rose-300 border-rose-500/40">
          {error || 'Match not found.'}
        </div>
      </div>
    );
  }

  const handleSyncReal = async () => {
    if (!match?.externalMatchId) return;
    setSyncingReal(true);
    try {
      const { data } = await api.post(`/real/matches/${match.externalMatchId}/sync`);
      if (data.match) setMatch(data.match);
      if (data.newDeliveriesCount > 0) {
        toast.success(`Synced ${data.newDeliveriesCount} new real deliveries`);
      } else if (data.notices?.length > 0) {
        toast(data.notices[0], { icon: 'ℹ️' });
      } else {
        toast.success('Match synced (up to date)');
      }
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to sync real match right now.'));
    } finally {
      setSyncingReal(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <ScoreboardCard
        match={match}
        wsStatus={wsStatus}
        lastBallSeq={lastBallSeq}
        onSyncReal={match.source === 'cricapi' ? handleSyncReal : null}
        syncingReal={syncingReal}
      />
      {match.source === 'cricapi' && (match.externalStatus || match.syncError) && (
        <div
          className={`rounded-xl px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 border ${
            match.syncError
              ? 'bg-rose-500/10 border-rose-500/40 text-rose-200'
              : 'bg-sky-500/10 border-sky-500/30 text-sky-200'
          }`}
        >
          <span>{match.syncError ? `Sync warning: ${match.syncError}` : match.externalStatus}</span>
          {match.lastSyncedAt && (
            <span className="font-mono text-slate-400">
              Last synced: {new Date(match.lastSyncedAt).toLocaleTimeString()}
            </span>
          )}
        </div>
      )}

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-navy-800">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setSearchParams({ tab: tab.id })}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-t-lg text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
                isActive
                  ? 'border-pitch-400 text-pitch-400 bg-navy-900/70'
                  : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-navy-900/40'
              }`}
            >
              <tab.icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'commentary' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2">
            <CommentaryFeed balls={balls} />
          </div>
          <div className="space-y-5">
            <PredictionPanel matchId={matchId} match={match} onPredictionSubmitted={loadLeaderboard} />
            <LeaderboardPanel leaderboard={leaderboard.slice(0, 8)} onRefresh={loadLeaderboard} loading={loadingBoard} />
          </div>
        </div>
      )}

      {activeTab === 'stats' && <MatchStatsPanel match={match} />}

      {activeTab === 'predictions' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <PredictionPanel matchId={matchId} match={match} onPredictionSubmitted={loadLeaderboard} />
          <LeaderboardPanel leaderboard={leaderboard} onRefresh={loadLeaderboard} loading={loadingBoard} />
        </div>
      )}

      {activeTab === 'chat' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2">
            <FanChatPanel matchId={matchId} messages={chatMessages} />
          </div>
          <div>
            <LeaderboardPanel leaderboard={leaderboard.slice(0, 8)} onRefresh={loadLeaderboard} loading={loadingBoard} />
          </div>
        </div>
      )}

      {activeTab === 'ask' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2">
            <AskMatchPanel matchId={matchId} />
          </div>
          <div>
            <CommentaryFeed balls={balls.slice(-15)} />
          </div>
        </div>
      )}
    </div>
  );
}
