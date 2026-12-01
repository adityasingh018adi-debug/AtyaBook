import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { STATIONS } from '../../shared/stations';

// ---------------------------------------------------------------- Panel (dark translucent window)
export function Panel(props: { kicker?: string; title: React.ReactNode; onClose?: () => void; right?: React.ReactNode; children: React.ReactNode; width?: string; testId?: string }) {
  return (
    <div className={`panel pop flex flex-col max-h-full ${props.width ?? 'w-[1060px]'} max-w-full`} data-testid={props.testId}>
      <div className="flex items-start justify-between px-5 pt-4 pb-3">
        <div>
          {props.kicker && <div className="text-[10px] tracking-[.2em] uppercase text-slate-400">{props.kicker}</div>}
          <div className="text-[19px] font-extrabold tracking-wide text-white">{props.title}</div>
        </div>
        <div className="flex items-center gap-3">
          {props.right}
          {props.onClose && <button aria-label="Close" onClick={props.onClose} className="text-slate-400 hover:text-white text-lg leading-none px-1">×</button>}
        </div>
      </div>
      <div className="px-5 pb-5 overflow-auto min-h-0">{props.children}</div>
    </div>
  );
}

export function Field(props: { label: string; children: React.ReactNode; className?: string; error?: string }) {
  return (
    <label className={`block ${props.className ?? ''}`}>
      <span className="lbl">{props.label}</span>
      {props.children}
      {props.error && <span className="block text-[10.5px] text-rose-300 mt-0.5">{props.error}</span>}
    </label>
  );
}

export function Toggle(props: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; title?: string; testId?: string }) {
  return (
    <button type="button" role="switch" aria-checked={props.checked} title={props.title} disabled={props.disabled} data-testid={props.testId}
      onClick={() => props.onChange(!props.checked)}
      className={`relative w-9 h-5 rounded-full transition ${props.checked ? 'bg-emerald-400' : 'bg-slate-500/50'} ${props.disabled ? 'opacity-70 cursor-not-allowed' : ''}`}>
      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${props.checked ? 'left-[18px]' : 'left-0.5'}`} />
    </button>
  );
}

export function YesNo(props: { value: boolean; onChange: (v: boolean) => void; testId?: string }) {
  return (
    <div className="inline-flex rounded-md overflow-hidden border border-white/15 text-[10.5px] font-bold" data-testid={props.testId}>
      <button type="button" onClick={() => props.onChange(true)} className={`px-2.5 py-1 ${props.value ? 'bg-ocean-500 text-white' : 'text-slate-300 hover:bg-white/10'}`}>YES</button>
      <button type="button" onClick={() => props.onChange(false)} className={`px-2.5 py-1 ${!props.value ? 'bg-ocean-500 text-white' : 'text-slate-300 hover:bg-white/10'}`}>NO</button>
    </div>
  );
}

export function StationInput(props: { value: string; onChange: (v: string) => void; placeholder?: string; error?: boolean; testId?: string }) {
  const [open, setOpen] = useState(false);
  const q = props.value.trim().toUpperCase();
  const list = q.length === 0 ? [] : STATIONS.filter(([c, n]) => c.startsWith(q) || n.toUpperCase().includes(q)).slice(0, 8);
  return (
    <div className="relative">
      <input data-testid={props.testId} className={`inp ${props.error ? 'err' : ''}`} value={props.value} placeholder={props.placeholder}
        onChange={(e) => { props.onChange(e.target.value.toUpperCase()); setOpen(true); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} />
      {open && list.length > 0 && !(list.length === 1 && list[0][0] === q) && (
        <div className="absolute z-30 mt-1 w-full max-h-56 overflow-auto rounded-md bg-navy-800 border border-white/15 shadow-xl">
          {list.map(([c, n]) => (
            <button key={c} type="button" onMouseDown={() => { props.onChange(c); setOpen(false); }}
              className="w-full text-left px-2.5 py-1.5 text-[12px] hover:bg-ocean-500/30 flex justify-between">
              <span className="font-bold text-white">{c}</span><span className="text-slate-400">{n}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Empty(props: { title: string; sub?: string }) {
  return (
    <div className="py-10 text-center">
      <div className="text-[14px] font-bold text-white">{props.title}</div>
      {props.sub && <div className="text-[12.5px] text-sky-300/80 mt-2">{props.sub}</div>}
    </div>
  );
}

export function StatusChip({ s }: { s: string | null | undefined }) {
  const v = (s ?? '').toUpperCase();
  const cls = /CONFIRMED|ACTIVE|AUTHORIZED|VALID|PAID|CAPTURED|BOOKED|REFUNDED|OK/.test(v) && !/NOT_|INVALID|NOT /.test(v)
    ? 'bg-emerald-500/20 text-emerald-300'
    : /RAC|WAIT|PENDING|RUNNING|TRIAL|CREATED|SAVED/.test(v) ? 'bg-amber-500/20 text-amber-300'
    : /FAIL|INVALID|EXPIRED|CANCEL|NOT|INACTIVE|DECLINED|MISSING/.test(v) ? 'bg-rose-500/20 text-rose-300'
    : 'bg-slate-500/20 text-slate-300';
  return <span className={`chip ${cls}`}>{s || '—'}</span>;
}

// ---------------------------------------------------------------- toasts + confirm
type Toast = { id: number; kind: 'ok' | 'err' | 'info'; msg: string };
const Ctx = createContext<{ toast: (kind: Toast['kind'], msg: string) => void; confirm: (msg: string, opts?: { danger?: boolean; ok?: string }) => Promise<boolean> }>(null!);
export const useUi = () => useContext(Ctx);

export function UiProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dlg, setDlg] = useState<{ msg: string; danger?: boolean; ok?: string; resolve: (v: boolean) => void } | null>(null);
  const idRef = useRef(1);
  const toast = useCallback((kind: Toast['kind'], msg: string) => {
    const id = idRef.current++;
    setToasts((t) => [...t, { id, kind, msg }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'err' ? 6500 : 3500);
  }, []);
  const confirm = useCallback((msg: string, opts?: { danger?: boolean; ok?: string }) => new Promise<boolean>((resolve) => setDlg({ msg, ...opts, resolve })), []);
  useEffect(() => {
    if (!dlg) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { dlg.resolve(false); setDlg(null); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [dlg]);
  return (
    <Ctx.Provider value={{ toast, confirm }}>
      {children}
      <div className="fixed bottom-[84px] right-4 z-[100] flex flex-col gap-2 w-[360px]">
        {toasts.map((t) => (
          <div key={t.id} data-testid="toast" className={`pop rounded-lg px-3.5 py-2.5 text-[12.5px] shadow-xl border backdrop-blur-xl ${t.kind === 'ok' ? 'bg-emerald-600/90 border-emerald-300/40' : t.kind === 'err' ? 'bg-rose-700/95 border-rose-300/40' : 'bg-navy-700/95 border-white/15'}`}>{t.msg}</div>
        ))}
      </div>
      {dlg && (
        <div className="fixed inset-0 z-[90] bg-black/50 grid place-items-center">
          <div className="panel pop w-[420px] p-5">
            <div className="text-[13.5px] whitespace-pre-line">{dlg.msg}</div>
            <div className="flex justify-end gap-2 mt-5">
              <button className="btn-ghost" onClick={() => { dlg.resolve(false); setDlg(null); }}>Cancel</button>
              <button data-testid="confirm-ok" className={dlg.danger ? 'btn bg-rose-600 hover:bg-rose-500 text-white' : 'btn-primary'} onClick={() => { dlg.resolve(true); setDlg(null); }}>{dlg.ok ?? 'OK'}</button>
            </div>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

/** Wrap an async action with toast-based error reporting. */
export function useAction() {
  const { toast } = useUi();
  return useCallback(async <T,>(fn: () => Promise<T>, okMsg?: string | ((r: T) => string | null)): Promise<T | undefined> => {
    try {
      const r = await fn();
      const m = typeof okMsg === 'function' ? okMsg(r) : okMsg;
      if (m) toast('ok', m);
      return r;
    } catch (e: any) { toast('err', e.message ?? String(e)); return undefined; }
  }, [toast]);
}
