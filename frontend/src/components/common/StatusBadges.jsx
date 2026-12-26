import { Radio, WifiOff, RefreshCw } from 'lucide-react';

export function ConnectionBadge({ status }) {
  if (status === 'live') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-pitch-500/15 border border-pitch-500/40 text-pitch-400 text-xs font-semibold tracking-wide">
        <span className="h-2 w-2 rounded-full bg-pitch-400 animate-pulse-live" />
        LIVE
      </span>
    );
  }
  if (status === 'reconnecting' || status === 'connecting') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-semibold tracking-wide">
        <RefreshCw className="h-3 w-3 animate-spin" />
        {status === 'reconnecting' ? 'SYNCING' : 'CONNECTING'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-semibold tracking-wide">
      <WifiOff className="h-3 w-3" />
      OFFLINE
    </span>
  );
}

export function LiveDot() {
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-pitch-400">
      <Radio className="h-3.5 w-3.5 animate-pulse" />
      Live
    </span>
  );
}

export function LoadingSpinner({ label = 'Loading...' }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 gap-3 text-slate-400">
      <div className="h-8 w-8 rounded-full border-2 border-navy-700 border-t-pitch-400 animate-spin" />
      <p className="text-sm">{label}</p>
    </div>
  );
}
