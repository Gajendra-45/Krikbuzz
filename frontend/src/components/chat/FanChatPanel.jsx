import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquare, Send, ShieldAlert } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, extractApiError } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { formatTime } from '../../utils/format';

export function FanChatPanel({ matchId, messages }) {
  const { user } = useAuth();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages?.length]);

  const handleSend = async (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || !user) return;
    setSending(true);
    setFeedback(null);

    try {
      await api.post(`/matches/${matchId}/chat`, { text: trimmed });
      setText('');
    } catch (err) {
      const status = err?.response?.status;
      const msg = extractApiError(err, 'Failed to send message');
      if (status === 422) {
        setFeedback({ type: 'moderation', text: msg });
        toast.error('Message blocked by moderation');
      } else if (status === 429) {
        setFeedback({ type: 'rate', text: msg });
        toast.error('Slow down — max 5 messages per 10s');
      } else {
        setFeedback({ type: 'error', text: msg });
        toast.error(msg);
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="card-surface flex flex-col h-[520px] overflow-hidden">
      <div className="px-4 py-3 bg-navy-850 border-b border-navy-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-pitch-400" />
          <h3 className="text-sm font-semibold text-white">Live Fan Chat</h3>
        </div>
        <span className="text-[11px] text-slate-400">AI moderated • 5 msg / 10s</span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {!messages || messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-sm text-slate-500">
            No messages yet. Say hello to fellow cricket fans!
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = user?.id === msg.userId;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-2 mb-1 text-[11px] text-slate-400">
                  <span className="font-semibold text-slate-300">{msg.username}</span>
                  <span>{formatTime(msg.createdAt)}</span>
                </div>
                <div
                  className={`max-w-[85%] rounded-xl px-3.5 py-2 text-sm leading-relaxed ${
                    isMine
                      ? 'bg-pitch-600/25 border border-pitch-500/40 text-white'
                      : 'bg-navy-800 border border-navy-700 text-slate-200'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      <div className="p-3 border-t border-navy-800 bg-navy-850">
        {feedback && (
          <div className="mb-2 flex items-center gap-2 rounded-lg bg-rose-500/15 border border-rose-500/40 px-3 py-2 text-xs text-rose-200">
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{feedback.text}</span>
          </div>
        )}

        {user ? (
          <form onSubmit={handleSend} className="flex items-center gap-2">
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={500}
              placeholder="React to the latest ball..."
              className="input-field !py-2"
              disabled={sending}
            />
            <button type="submit" disabled={sending || !text.trim()} className="btn-primary !px-3.5 !py-2 shrink-0">
              <Send className="h-4 w-4" />
            </button>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-3 text-xs text-slate-300">
            <span>Sign in to join the live conversation.</span>
            <Link to="/login" className="btn-primary !py-1.5 !px-3 !text-xs">
              Log in
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
