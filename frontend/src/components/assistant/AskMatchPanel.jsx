import { useState } from 'react';
import { Bot, Send, Sparkles } from 'lucide-react';
import { api, extractApiError } from '../../services/api';

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'What is the current score?',
  'How many wickets have fallen?',
  'What is the current run rate?',
  'How many sixes have been hit?',
  'What happened in the last over?',
];

export function AskMatchPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [history, setHistory] = useState([
    {
      role: 'assistant',
      text: 'Ask me anything grounded in the live match database — top scorer, wickets, run rate, sixes, or the last over.',
      source: 'system',
    },
  ]);

  const ask = async (qText) => {
    const clean = qText.trim();
    if (!clean || asking) return;

    setHistory((prev) => [...prev, { role: 'user', text: clean }]);
    setQuestion('');
    setAsking(true);

    try {
      const { data } = await api.post(`/matches/${matchId}/ask`, { question: clean });
      setHistory((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: data.answer,
          source: data.source,
        },
      ]);
    } catch (err) {
      setHistory((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: extractApiError(err, 'Could not answer that right now.'),
          source: 'error',
        },
      ]);
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="card-surface flex flex-col h-[520px] overflow-hidden">
      <div className="px-4 py-3 bg-navy-850 border-b border-navy-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-pitch-400" />
          <h3 className="text-sm font-semibold text-white">Ask the Match AI</h3>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-pitch-400 font-medium">
          <Sparkles className="h-3 w-3" />
          DB-grounded
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {history.map((item, idx) => (
          <div
            key={idx}
            className={`flex flex-col ${item.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                item.role === 'user'
                  ? 'bg-pitch-600/25 border border-pitch-500/40 text-white'
                  : 'bg-navy-800 border border-navy-700 text-slate-200'
              }`}
            >
              {item.text}
              {item.role === 'assistant' && item.source && item.source !== 'system' && (
                <div className="mt-1.5 text-[10px] font-mono uppercase tracking-wider text-slate-400">
                  source: {item.source}
                </div>
              )}
            </div>
          </div>
        ))}
        {asking && (
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <div className="h-4 w-4 rounded-full border-2 border-navy-700 border-t-pitch-400 animate-spin" />
            Checking live database facts...
          </div>
        )}
      </div>

      <div className="p-3 border-t border-navy-800 bg-navy-850 space-y-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {SUGGESTED_QUESTIONS.map((sq) => (
            <button
              key={sq}
              type="button"
              onClick={() => ask(sq)}
              disabled={asking}
              className="shrink-0 text-[11px] px-2.5 py-1 rounded-full bg-navy-900 hover:bg-navy-700 border border-navy-700 text-slate-300 transition-colors"
            >
              {sq}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask(question);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={300}
            placeholder="Ask a grounded question about this match..."
            className="input-field !py-2"
            disabled={asking}
          />
          <button type="submit" disabled={asking || !question.trim()} className="btn-primary !px-3.5 !py-2 shrink-0">
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
