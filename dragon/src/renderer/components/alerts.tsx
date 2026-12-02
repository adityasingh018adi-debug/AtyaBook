import { useEffect, useState } from 'react';
import { AppAlert } from '../../shared/types';
import { formatCountdown, windowPhase } from '../../shared/bookingWindow';

/** Re-renders every `ms` and returns the current time. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

let ctx: AudioContext | null = null;
/** Short three-tone chime made with Web Audio (no sound files needed). */
export function playChime(urgent = false) {
  try {
    ctx = ctx ?? new AudioContext();
    const notes = urgent ? [880, 1175, 880, 1175] : [784, 988, 1319];
    notes.forEach((f, i) => {
      const o = ctx!.createOscillator(); const g = ctx!.createGain();
      const t = ctx!.currentTime + i * 0.18;
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.connect(g).connect(ctx!.destination); o.start(t); o.stop(t + 0.17);
    });
  } catch { /* audio unavailable */ }
}

export function AlertBanner({ alert, onOpen, onClose }: { alert: AppAlert; onOpen: () => void; onClose: () => void }) {
  const urgent = alert.kind === 'reminder-open' || alert.kind === 'run';
  return (
    <div className="absolute top-3 inset-x-0 z-[60] flex justify-center pointer-events-none">
    <div data-testid="alert-banner" className={`pointer-events-auto pop w-[620px] max-w-[92%] rounded-xl border px-4 py-3 flex items-center gap-3 shadow-glow backdrop-blur-xl ${urgent ? 'bg-amber-500/90 border-amber-200/60 text-navy-950' : 'bg-navy-700/95 border-cyanx/40'}`}>
      <span className="text-[20px]">{alert.kind === 'run' ? '⚠' : '⏰'}</span>
      <div className="flex-1 min-w-0">
        <div className="font-extrabold text-[13.5px] truncate">{alert.title}</div>
        <div className={`text-[12px] ${urgent ? 'text-navy-900' : 'text-slate-300'}`}>{alert.body}</div>
      </div>
      {(alert.runId || alert.ticketId) && <button data-testid="alert-open" className={urgent ? 'btn bg-navy-950 text-white hover:bg-navy-800' : 'btn-primary'} onClick={onOpen}>{alert.runId ? 'Open run' : 'Book Tickets'}</button>}
      <button aria-label="Dismiss" className="text-lg px-1 opacity-70 hover:opacity-100" onClick={onClose}>×</button>
    </div>
    </div>
  );
}

/** Small countdown badge for a ticket's booking window. */
export function WindowBadge({ date, quota, cls, now, testId }: { date: string; quota: string; cls: string; now: Date; testId?: string }) {
  const { phase, msLeft, window } = windowPhase(date, quota, cls, now);
  if (!window) return <span className="text-slate-500">—</span>;
  const title = `${window.label}`;
  if (phase === 'departed') return <span title={title} className="chip bg-slate-500/20 text-slate-400">Departed</span>;
  if (phase === 'open') return <span title={title} data-testid={testId} className="chip bg-emerald-500/25 text-emerald-300">OPEN</span>;
  return <span title={title} data-testid={testId} className={`font-mono text-[11.5px] font-bold ${phase === 'soon' ? 'text-amber-300 animate-pulse' : 'text-cyanx'}`}>{formatCountdown(msLeft)}</span>;
}
