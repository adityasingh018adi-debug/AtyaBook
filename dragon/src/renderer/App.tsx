import { useEffect, useRef, useState } from 'react';
import { call, on } from './api';
import { UiProvider, useAction, useUi } from './components/ui';
import { DragonMark } from './components/Logo';
import Login from './screens/Login';
import NewTicket from './screens/NewTicket';
import BookTickets from './screens/BookTickets';
import Tokens from './screens/Tokens';
import { Preferences, NetworkConfig } from './screens/Settings';
import IrctcId from './screens/IrctcId';
import Payment from './screens/Payment';
import History from './screens/History';
import RunMonitor from './screens/RunMonitor';
import { About, Logs, Backups } from './screens/AppMenu';
import Home from './screens/Home';
import { AppAlert, AppInfo, RunState, TicketConfig } from '../shared/types';
import { AlertBanner, playChime } from './components/alerts';
import { formatCountdown, windowPhase } from '../shared/bookingWindow';

const WAITING_TEXT: Record<string, string> = {
  waiting_captcha: 'type the verification code',
  waiting_payment: 'approve the payment',
  waiting_review: 'review availability and continue',
};

export type Screen = 'home' | 'new' | 'book' | 'tokens' | 'prefs' | 'network' | 'irctc' | 'payment' | 'history' | 'about' | 'logs' | 'backups';

export default function App() {
  return <UiProvider><Root /></UiProvider>;
}

function Root() {
  const [auth, setAuth] = useState<{ hasUser: boolean; user: string | null } | null>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => { void call('auth.status').then(setAuth); void call('app.info').then(setInfo); }, []);
  if (!auth || !info) return <div className="h-full desktop-bg" />;
  return (
    <div className="h-full desktop-bg flex flex-col">
      <TitleBar info={info} />
      {auth.user ? <Shell info={info} user={auth.user} onLock={() => setAuth({ ...auth, user: null })} />
        : <Login hasUser={auth.hasUser} onDone={(user) => setAuth({ hasUser: true, user })} />}
    </div>
  );
}

function TitleBar({ info }: { info: AppInfo }) {
  return (
    <div className="drag h-[34px] shrink-0 flex items-center gap-2 px-3 bg-navy-900/80 border-b border-white/10 text-[12px]">
      <DragonMark size={18} />
      <span className="font-bold tracking-wide">Dragon PRO</span>
      <span className="text-slate-400">v{info.version}</span>
      <span className="ml-3 flex items-center gap-1 text-emerald-300/90 text-[11px]">🔒 {info.encryption.split('·')[0]}</span>
    </div>
  );
}

function Shell({ info, user, onLock }: { info: AppInfo; user: string; onLock: () => void }) {
  const [screen, setScreen] = useState<Screen>('home');
  const [editId, setEditId] = useState<number | null>(null);
  const [runs, setRuns] = useState<Record<string, RunState>>({});
  const [activeRun, setActiveRun] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [alert, setAlert] = useState<AppAlert | null>(null);
  const [tickets, setTickets] = useState<TicketConfig[]>([]);
  const activeRunRef = useRef<string | null>(null);
  const { toast } = useUi();
  const act = useAction();

  useEffect(() => on('runs:update', (s: RunState) => {
    setRuns((r) => ({ ...r, [s.runId]: s }));
    if (s.status === 'completed' || s.status === 'failed') setRefreshKey((k) => k + 1);
  }), []);
  useEffect(() => { void call<TicketConfig[]>('tickets.list').then(setTickets); }, [refreshKey, screen]);
  useEffect(() => on('app:alert', (a: AppAlert & { open?: boolean }) => {
    if (a.sound) playChime(a.kind === 'reminder-open' || a.kind === 'run');
    if (a.open) { if (a.runId) setActiveRun(a.runId); else if (a.ticketId) setScreen('book'); setAlert(null); return; }
    if (a.runId && a.runId === activeRunRef.current) return; // already looking at that run
    setAlert(a);
    if (a.kind === 'reminder-before' || a.kind === 'reminder-open') setRefreshKey((k) => k + 1);
  }), []);
  useEffect(() => on('update:status', (u: any) => {
    if (u.status === 'available') toast('info', `Update ${u.version} available – open DRAGON menu → Check for updates`);
    if (u.status === 'downloaded') toast('ok', `Update ${u.version} downloaded – restart to install`);
  }), [toast]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !activeRun && screen !== 'home') setScreen('home');
      if (e.ctrlKey && e.key.toLowerCase() === 'n') { setEditId(null); setScreen('new'); }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [activeRun, screen]);

  useEffect(() => { activeRunRef.current = activeRun; }, [activeRun]);
  // hiding a run that is still waiting for the user keeps a reminder on screen
  const hideRun = (r: RunState) => {
    setActiveRun(null);
    const need = WAITING_TEXT[r.status];
    if (need) setAlert({ kind: 'run', runId: r.runId, title: `${r.ticketName}: action needed`, body: `Dragon PRO is waiting for you to ${need}.`, sound: false });
  };
  const go = (s: Screen) => { if (s === 'new') setEditId(null); setScreen(s); };
  const launch = async (ticketId: number) => {
    const st = await act(() => call<RunState>('runs.start', ticketId));
    if (st) { setRuns((r) => ({ ...r, [st.runId]: st })); setActiveRun(st.runId); }
  };
  const close = () => setScreen('home');
  const liveRuns = Object.values(runs).filter((r) => !['completed', 'failed', 'cancelled'].includes(r.status));

  return (
    <>
      <main className="flex-1 min-h-0 flex items-center justify-center p-5 relative">
        {screen === 'home' && <Home user={user} go={go} refreshKey={refreshKey} />}
        {screen === 'new' && <NewTicket key={editId ?? 'new'} editId={editId} onClose={close} onSaved={() => setRefreshKey((k) => k + 1)} onLaunch={launch} />}
        {screen === 'book' && <BookTickets onClose={close} refreshKey={refreshKey} onEdit={(id) => { setEditId(id); setScreen('new'); }} onLaunch={launch} />}
        {screen === 'tokens' && <Tokens onClose={close} />}
        {screen === 'prefs' && <Preferences onClose={close} />}
        {screen === 'network' && <NetworkConfig onClose={close} />}
        {screen === 'irctc' && <IrctcId onClose={close} />}
        {screen === 'payment' && <Payment onClose={close} refreshKey={refreshKey} />}
        {screen === 'history' && <History onClose={close} refreshKey={refreshKey} />}
        {screen === 'about' && <About info={info} onClose={close} />}
        {screen === 'logs' && <Logs onClose={close} />}
        {screen === 'backups' && <Backups info={info} onClose={close} />}
        {alert && <AlertBanner alert={alert} onClose={() => setAlert(null)}
          onOpen={() => { if (alert.runId) setActiveRun(alert.runId); else setScreen('book'); setAlert(null); }} />}
        {activeRun && runs[activeRun] && <RunMonitor run={runs[activeRun]} onClose={() => hideRun(runs[activeRun])} onHistory={() => { setActiveRun(null); setScreen('history'); }} />}
      </main>
      <Dock screen={screen} go={go} onLock={async () => { await call('auth.logout'); onLock(); }} liveRuns={liveRuns} openRun={setActiveRun} tickets={tickets} />
    </>
  );
}

function useClickAway(ref: React.RefObject<HTMLElement>, fn: () => void) {
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) fn(); };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, [ref, fn]);
}

function NextWindow({ tickets, now, go }: { tickets: TicketConfig[]; now: Date; go: (s: Screen) => void }) {
  // the ticket whose booking window opens next (or is open right now)
  const next = tickets
    .filter((t) => t.status !== 'BOOKED')
    .map((t) => ({ t, ...windowPhase(t.date, t.quota, t.cls, now) }))
    .filter((x) => x.phase === 'upcoming' || x.phase === 'soon' || (x.phase === 'open' && x.msLeft > -10 * 60_000))
    .sort((a, b) => a.msLeft - b.msLeft)[0];
  if (!next) return null;
  const open = next.phase === 'open';
  return (
    <button data-testid="next-window" onClick={() => go('book')} title={next.window?.label}
      className={`shrink-0 h-10 px-3 rounded-xl border text-left leading-tight max-w-[150px] xl:max-w-[230px] ${open ? 'bg-emerald-500/20 border-emerald-400/60 animate-pulse' : next.phase === 'soon' ? 'bg-amber-500/20 border-amber-400/60' : 'bg-navy-950/70 border-white/10'}`}>
      <div className="text-[10px] text-slate-300 truncate">{next.t.ticketName} · {open ? 'booking open' : 'opens in'}</div>
      <div className={`font-mono font-bold text-[13px] ${open ? 'text-emerald-300' : next.phase === 'soon' ? 'text-amber-300' : 'text-cyanx'}`}>{open ? 'OPEN NOW' : formatCountdown(next.msLeft)}</div>
    </button>
  );
}

function Dock({ screen, go, onLock, liveRuns, openRun, tickets }: { screen: Screen; go: (s: Screen) => void; onLock: () => void; liveRuns: RunState[]; openRun: (id: string) => void; tickets: TicketConfig[] }) {
  const [menu, setMenu] = useState<'app' | 'settings' | null>(null);
  const [clock, setClock] = useState(new Date());
  const appRef = useRef<HTMLDivElement>(null);
  const setRef = useRef<HTMLDivElement>(null);
  const act = useAction();
  const { confirm } = useUi();
  useClickAway(appRef, () => menu === 'app' && setMenu(null));
  useClickAway(setRef, () => menu === 'settings' && setMenu(null));
  useEffect(() => { const t = setInterval(() => setClock(new Date()), 1000); return () => clearInterval(t); }, []);
  const ring = (s: Screen | Screen[]) => ([] as Screen[]).concat(s).includes(screen) ? 'ring-2 ring-white/80 ring-offset-2 ring-offset-navy-900' : '';
  const pick = (fn: () => void) => () => { setMenu(null); fn(); };

  return (
    <nav className="shrink-0 h-[60px] mx-3 mb-3 rounded-2xl bg-navy-900/85 backdrop-blur-xl border border-white/10 flex items-center gap-2 xl:gap-2.5 px-3 shadow-glow" data-testid="dock">
      <div className="relative" ref={appRef}>
        <button data-testid="nav-app" onClick={() => setMenu(menu === 'app' ? null : 'app')} className="shrink-0 h-10 pl-2 pr-3 rounded-full bg-navy-950/80 border border-white/10 flex items-center gap-2 hover:bg-navy-800">
          <DragonMark size={24} />
          <span className="font-extrabold tracking-wider text-[14px] hidden xl:inline">DRAGON</span>
          <span className="chip bg-emerald-500 text-white rounded-full px-2">PRO</span>
          <span className="text-slate-400 text-xs">▾</span>
        </button>
        {menu === 'app' && (
          <div className="absolute bottom-12 left-0 w-56 panel p-2 pop z-50">
            {([['Home', () => go('home')], ['About & version', () => go('about')], ['Check for updates', () => act(() => call('update.check'), (r: any) => r.status === 'dev' ? r.message : r.version ? `Latest version: ${r.version}` : 'Checked for updates')],
              ['Backups', () => go('backups')], ['Error logs', () => go('logs')], ['Lock (log out)', onLock],
              ['Quit', async () => { if (await confirm('Quit Dragon PRO?')) void call('app.quit'); }]] as [string, () => void][]).map(([l, f]) => (
              <button key={l} onClick={pick(f)} className="w-full text-left px-3 py-2 rounded-md text-[12.5px] hover:bg-ocean-500/25">{l}</button>
            ))}
          </div>
        )}
      </div>

      <div className="flex-1 flex items-center justify-center gap-2 min-w-0">
        <button data-testid="nav-new" onClick={() => go('new')} className={`dock-btn bg-gradient-to-r from-indigo-500 to-violet-500 ${ring('new')}`}><span className="w-5 h-5 rounded-full bg-white/25 grid place-items-center text-[13px]">+</span> New Ticket</button>
        <button data-testid="nav-book" onClick={() => go('book')} className={`dock-btn bg-ocean-500 ${ring('book')}`}>Book Tickets</button>
        <button data-testid="nav-tokens" onClick={() => go('tokens')} className={`dock-btn bg-orange-400 ${ring('tokens')}`}>Tokens</button>
        <div className="relative" ref={setRef}>
          <button data-testid="nav-settings" onClick={() => setMenu(menu === 'settings' ? null : 'settings')} className={`dock-btn bg-indigo-400/90 ${ring(['prefs', 'network'])}`}>Settings <span className="text-xs">▾</span></button>
          {menu === 'settings' && <SettingsMenu go={(s) => { setMenu(null); go(s); }} close={() => setMenu(null)} />}
        </div>
        <button data-testid="nav-irctc" onClick={() => go('irctc')} className={`dock-btn bg-ocean-600 ${ring('irctc')}`}>IRCTC ID</button>
        <button data-testid="nav-payment" onClick={() => go('payment')} className={`dock-btn bg-amber-400 ${ring('payment')}`}>Payment</button>
        <button data-testid="nav-history" onClick={() => go('history')} className={`dock-btn bg-emerald-500 ${ring('history')}`}>History</button>
      </div>

      {liveRuns.length > 0 && (
        <button onClick={() => openRun(liveRuns[0].runId)} className="h-8 px-3 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[11.5px] font-bold animate-pulse whitespace-nowrap shrink-0">
          ● {liveRuns.length}<span className="hidden xl:inline"> run{liveRuns.length > 1 ? 's' : ''}</span> {liveRuns.some((r) => r.status.startsWith('waiting')) ? <span className="hidden xl:inline">– needs you</span> : ''}
        </button>
      )}
      <NextWindow tickets={tickets} now={clock} go={go} />
      <div className="shrink-0 h-10 px-3 rounded-xl bg-navy-950/70 border border-white/10 text-right leading-tight">
        <div className="font-mono font-bold text-[14px]" data-testid="clock">{clock.toLocaleTimeString('en-GB')}</div>
        <div className="text-[10px] text-slate-400">{clock.toLocaleDateString('en-GB')}</div>
      </div>
    </nav>
  );
}

function SettingsMenu({ go, close }: { go: (s: Screen) => void; close: () => void }) {
  const act = useAction();
  const { confirm } = useUi();
  const item = 'w-full text-left px-3 py-2 rounded-md text-[12.5px] font-semibold bg-ocean-500/15 border border-ocean-400/30 hover:bg-ocean-500/35';
  const run = (fn: () => Promise<unknown>) => () => { close(); void fn(); };
  return (
    <div className="absolute bottom-12 left-1/2 -translate-x-1/2 w-64 panel p-2.5 pop z-50 space-y-1.5" data-testid="settings-menu">
      <button className={item} onClick={() => go('irctc')}>🔐 Manual login (authorized provider)</button>
      <button className={item} onClick={() => go('network')}>Network configuration</button>
      <button className={item} onClick={run(() => act(() => call('data.export'), (p) => p ? `Exported to ${p}` : null))}>Export</button>
      <button className={item} onClick={run(() => act(() => call('data.import'), (r: any) => r ? `Imported ${r.tickets} tickets, ${r.accounts} accounts, ${r.bookings} bookings` : null))}>Import</button>
      <div className="text-[10px] uppercase tracking-widest text-slate-400 px-1 pt-1">Cleanup</div>
      <button className={item} onClick={run(() => act(() => call('data.clearCache'), (n) => `Cache cleared (${n} entries)`))}>Clear cache</button>
      <button className={item} onClick={run(async () => { if (await confirm('Clear unsaved/temporary form drafts?')) await act(() => call('data.clearForms'), 'Temporary forms cleared'); })}>Clear forms</button>
      <button className={item} onClick={run(async () => { if (await confirm('Delete completed / failed run logs?')) await act(() => call('data.clearRuns'), (n) => `${n} run log(s) cleared`); })}>Clear runs</button>
      <div className="h-px bg-white/10 my-1" />
      <button className={item} onClick={() => go('prefs')}>⚙ Application preferences</button>
    </div>
  );
}
