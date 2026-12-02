import { useEffect, useMemo, useRef, useState } from 'react';
import { call } from '../api';
import { Panel, StationInput, Toggle, YesNo, useAction, useUi } from '../components/ui';
import { DragonMark } from '../components/Logo';
import {
  Availability, CLASSES, ENGINES, GATEWAYS, MAX_PASSENGERS, MODES, PROVIDER_ENVS, Passenger, ProviderAccount, QUOTAS, TicketConfig, TrainInfo,
} from '../../shared/types';
import { emptyTicket, normalizeStation, trainNumber, validateTicket, ValidationIssue } from '../../shared/validation';
import { formatCountdown, formatIst, windowPhase } from '../../shared/bookingWindow';
import { useNow } from '../components/alerts';

const GENDERS = ['Male', 'Female', 'Transgender'] as const;
const BERTHS = ['No Preference', 'Lower', 'Middle', 'Upper', 'Side Lower', 'Side Upper'] as const;
const FOODS = ['No Preference', 'Veg', 'Non Veg', 'Jain', 'No Food'] as const;

function tomorrow() { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); }

export default function NewTicket(props: { editId: number | null; onClose: () => void; onSaved: () => void; onLaunch: (id: number) => void }) {
  const [t, setT] = useState<TicketConfig>(() => ({ ...emptyTicket(), date: tomorrow() }));
  const [issues, setIssues] = useState<ValidationIssue[]>([]);
  const [accounts, setAccounts] = useState<ProviderAccount[]>([]);
  const [trains, setTrains] = useState<TrainInfo[] | null>(null);
  const [showTrains, setShowTrains] = useState(false);
  const [avl, setAvl] = useState<Availability | null>(null);
  const [savedPax, setSavedPax] = useState<any[]>([]);
  const [busy, setBusy] = useState('');
  const [dirty, setDirty] = useState(false);
  const { toast, confirm } = useUi();
  const act = useAction();
  const loaded = useRef(false);
  const now = useNow();
  const win = windowPhase(t.date, t.quota, t.cls, now);

  useEffect(() => {
    void (async () => {
      const [acc, pax, methods] = await Promise.all([call<ProviderAccount[]>('accounts.list'), call('passengers.list'), call<any[]>('paymethods.list')]);
      setAccounts(acc); setSavedPax(pax);
      if (props.editId) {
        const e = await call<TicketConfig>('tickets.get', props.editId);
        if (e) setT(e);
      } else {
        const d = await call<TicketConfig | null>('drafts.get');
        const active = methods.find((m) => m.active);
        setT((cur) => d ? { ...cur, ...d, id: undefined } : {
          ...cur, accountRef: acc.find((a) => a.status === 'ACTIVE')?.accountRef ?? '',
          gateway: active?.gateway ?? cur.gateway, altGateway: active?.backup ?? '',
        });
      }
      loaded.current = true;
    })();
  }, [props.editId]);

  // autosave temporary form (cleared from Settings → Clear forms)
  useEffect(() => {
    if (!loaded.current || props.editId || !dirty) return;
    const h = setTimeout(() => { void call('drafts.save', t); }, 600);
    return () => clearTimeout(h);
  }, [t, dirty, props.editId]);

  const set = <K extends keyof TicketConfig>(k: K, v: TicketConfig[K]) => { setT((x) => ({ ...x, [k]: v })); setDirty(true); };
  const setPax = (i: number, patch: Partial<Passenger>) => set('passengers', t.passengers.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const err = (f: string) => issues.find((i) => i.field === f);
  const env = t.providerEnv;

  const search = async () => {
    const from = normalizeStation(t.from), to = normalizeStation(t.to);
    if (!from || !to) return toast('err', 'Enter From and To station codes');
    setBusy('search');
    const r = await act(() => call<TrainInfo[]>('rail.searchTrains', env, from, to, t.date));
    setBusy('');
    if (r) { setTrains(r); setShowTrains(true); toast('info', `${r.length} trains found (${env.toLowerCase()})`); }
  };
  const availability = async () => {
    const tn = trainNumber(t.train);
    if (!tn || !t.cls) return toast('err', 'Select a train and class first');
    setBusy('avl');
    const r = await act(() => call<Availability>('rail.availability', env, tn, normalizeStation(t.from), normalizeStation(t.to), t.date, t.cls, t.quota));
    setBusy(''); if (r) setAvl(r);
  };

  const save = async (): Promise<number | null> => {
    const v = validateTicket(t);
    setIssues(v);
    if (v.length) { toast('err', v[0].message + (v.length > 1 ? ` (+${v.length - 1} more)` : '')); return null; }
    const r = await act(() => call<{ ok: boolean; id?: number; issues?: ValidationIssue[] }>('tickets.save', t));
    if (!r) return null;
    if (!r.ok) { setIssues(r.issues ?? []); toast('err', r.issues?.[0]?.message ?? 'Invalid'); return null; }
    setT((x) => ({ ...x, id: r.id })); setDirty(false);
    if (!props.editId) void call('drafts.save', null);
    toast('ok', `Ticket "${t.ticketName}" saved`); props.onSaved();
    return r.id!;
  };

  const launch = async () => {
    const v = validateTicket(t, { forLaunch: true });
    setIssues(v);
    if (v.length) return toast('err', v[0].message + (v.length > 1 ? ` (+${v.length - 1} more)` : ''));
    const settings = await call('settings.get');
    if (settings.confirmBeforeLaunch && !(await confirm(`Launch "${t.ticketName}" in ${env} mode?\n\nYou will be asked to complete human verification and to approve the payment yourself.`, { ok: 'Launch' }))) return;
    const id = t.id && !dirty ? t.id : await save();
    if (id) props.onLaunch(id);
  };

  const trainList = useMemo(() => {
    if (!trains) return [];
    const q = t.train.toUpperCase();
    return trains.filter((x) => !q || `${x.number} ${x.name}`.includes(q) || trainNumber(q) === x.number);
  }, [trains, t.train]);
  const selectedTrain = trains?.find((x) => x.number === trainNumber(t.train));

  return (
    <Panel testId="new-ticket" width="w-[1080px]" onClose={props.onClose}
      title={<span className="flex items-center gap-2"><DragonMark size={22} /><span className="text-cyanx">+</span> {props.editId ? 'EDIT TICKET' : 'BOOK A TICKET'}</span>}
      right={<span className={`chip ${env === 'SANDBOX' ? 'bg-amber-500/25 text-amber-200' : 'bg-emerald-500/25 text-emerald-200'}`}>{env === 'SANDBOX' ? 'SANDBOX MODE' : 'AUTHORIZED API'}</span>}>

      {/* ---------------- journey */}
      <div className="grid grid-cols-[1fr_auto_1fr_150px_auto] gap-2 items-end">
        <div><span className="lbl">From</span><StationInput testId="from" value={t.from} onChange={(v) => set('from', v)} placeholder="e.g. LTT" error={!!err('from')} /></div>
        <button type="button" title="Swap stations" data-testid="swap" onClick={() => { setT((x) => ({ ...x, from: x.to, to: x.from })); setDirty(true); }} className="h-8 w-9 grid place-items-center rounded-md hover:bg-white/10 text-[16px]">⇄</button>
        <div><span className="lbl">To</span><StationInput testId="to" value={t.to} onChange={(v) => set('to', v)} placeholder="e.g. BSB" error={!!err('to')} /></div>
        <div><span className="lbl">Date</span><input data-testid="date" type="date" className={`inp ${err('date') ? 'err' : ''}`} value={t.date} onChange={(e) => set('date', e.target.value)} /></div>
        <button data-testid="search" className="btn-primary w-[110px]" disabled={busy === 'search'} onClick={search}>{busy === 'search' ? '…' : 'Search'}</button>
      </div>

      <div className="grid grid-cols-[1fr_170px_170px_auto] gap-2 items-end mt-2">
        <div className="relative">
          <span className="lbl">Train</span>
          <input data-testid="train" className={`inp ${err('train') ? 'err' : ''}`} value={t.train} placeholder="Type a train number or name" onFocus={() => trains && setShowTrains(true)}
            onBlur={() => setTimeout(() => setShowTrains(false), 150)} onChange={(e) => { set('train', e.target.value); setShowTrains(true); setAvl(null); }} />
          {showTrains && trainList.length > 0 && (
            <div className="absolute z-30 mt-1 w-full max-h-64 overflow-auto rounded-md bg-navy-800 border border-white/15 shadow-xl" data-testid="train-list">
              {trainList.map((x) => (
                <button key={x.number} type="button" onMouseDown={() => { set('train', `${x.number} - ${x.name}`); if (!x.classes.includes(t.cls)) set('cls', x.classes[0]); setShowTrains(false); setAvl(null); }}
                  className="w-full text-left px-3 py-1.5 text-[12px] hover:bg-ocean-500/30 grid grid-cols-[60px_1fr_110px_120px] gap-2">
                  <b className="text-cyanx">{x.number}</b><span className="truncate">{x.name}</span><span className="text-slate-400">{x.departs} → {x.arrives}</span><span className="text-slate-400">{x.classes.join(' ')}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div><span className="lbl">Class</span>
          <select data-testid="cls" className={`inp ${err('cls') ? 'err' : ''}`} value={t.cls} onChange={(e) => { set('cls', e.target.value); setAvl(null); }}>
            <option value="">- Select -</option>
            {(selectedTrain?.classes ?? CLASSES).map((c) => <option key={c}>{c}</option>)}
          </select></div>
        <div><span className="lbl">Quota</span>
          <select data-testid="quota" className="inp" value={t.quota} onChange={(e) => { set('quota', e.target.value); setAvl(null); }}>{QUOTAS.map((q) => <option key={q}>{q}</option>)}</select></div>
        <button data-testid="availability" className="btn-primary w-[110px]" disabled={busy === 'avl'} onClick={availability}>{busy === 'avl' ? '…' : 'Availability'}</button>
      </div>
      {win.window && (
        <div className="mt-2 text-[11.5px] flex items-center gap-2" data-testid="window-info">
          <span className="text-slate-400">⏰ Booking opens</span>
          <b>{formatIst(win.window.opensAt)}</b>
          <span className="text-slate-400">({win.window.label}{!t.cls && t.quota.includes('TATKAL') ? ' – pick a class for the exact time' : ''})</span>
          {win.phase === 'open' ? <span className="chip bg-emerald-500/25 text-emerald-300">OPEN NOW</span>
            : win.phase === 'departed' ? <span className="chip bg-rose-500/20 text-rose-300">Journey date passed</span>
            : <span className={`font-mono font-bold ${win.phase === 'soon' ? 'text-amber-300' : 'text-cyanx'}`}>in {formatCountdown(win.msLeft)}</span>}
        </div>
      )}
      {avl && (
        <div className="mt-2 text-[12px] card px-3 py-1.5 flex gap-4" data-testid="avl-result">
          <span>Status: <b className={avl.status.startsWith('AVAILABLE') ? 'text-emerald-300' : avl.status.startsWith('RAC') ? 'text-amber-300' : 'text-rose-300'}>{avl.status}</b></span>
          <span>Base fare: <b>₹{avl.fare}</b>/passenger</span><span className="text-slate-400">{avl.cls} · {avl.quota} · {avl.date}</span>
        </div>
      )}

      {/* ---------------- passengers */}
      <div className="card mt-3 p-3">
        <div className="flex items-center justify-between">
          <div className="sec">👥 Passenger information (Max {MAX_PASSENGERS})</div>
          {savedPax.length > 0 && (
            <select className="inp w-56 h-7 text-[11.5px]" value="" data-testid="saved-pax" onChange={(e) => {
              const p = savedPax.find((x) => String(x.id) === e.target.value); if (!p) return;
              const np: Passenger = { name: p.name, age: p.age, gender: p.gender, berth: p.berth, food: p.food };
              const emptyIdx = t.passengers.findIndex((x) => !x.name.trim());
              if (emptyIdx >= 0) setPax(emptyIdx, np);
              else if (t.passengers.length < MAX_PASSENGERS) set('passengers', [...t.passengers, np]);
              else toast('err', `Maximum ${MAX_PASSENGERS} passengers`);
            }}>
              <option value="">+ Add saved passenger…</option>
              {savedPax.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.age}{p.gender[0]})</option>)}
            </select>
          )}
        </div>
        <div className="grid grid-cols-[40px_1fr_70px_130px_150px_150px_24px] gap-2 mt-2 text-[10px] font-bold uppercase tracking-wide text-slate-300">
          <span>S.No</span><span>Full name</span><span>Age</span><span>Gender</span><span>Berth pref</span><span>Food</span><span />
        </div>
        {t.passengers.map((p, i) => (
          <div key={i} className="grid grid-cols-[40px_1fr_70px_130px_150px_150px_24px] gap-2 mt-1.5 items-center" data-testid={`pax-row-${i}`}>
            <span className="text-[12px] pl-1">{i + 1}</span>
            <input data-testid={`pax-name-${i}`} className={`inp ${err(`pax${i}.name`) ? 'err' : ''}`} placeholder="Enter full name" value={p.name} onChange={(e) => setPax(i, { name: e.target.value })} />
            <input data-testid={`pax-age-${i}`} className={`inp ${err(`pax${i}.age`) ? 'err' : ''}`} placeholder="Age" inputMode="numeric" value={p.age} onChange={(e) => setPax(i, { age: e.target.value === '' ? '' : Number(e.target.value.replace(/\D/g, '')) })} />
            <select className={`inp ${err(`pax${i}.gender`) ? 'err' : ''}`} value={p.gender} onChange={(e) => setPax(i, { gender: e.target.value as Passenger['gender'] })}>{GENDERS.map((g) => <option key={g}>{g}</option>)}</select>
            <select className="inp" value={p.berth} onChange={(e) => setPax(i, { berth: e.target.value as Passenger['berth'] })}>{BERTHS.map((g) => <option key={g}>{g}</option>)}</select>
            <select className="inp" value={p.food} onChange={(e) => setPax(i, { food: e.target.value as Passenger['food'] })}>{FOODS.map((g) => <option key={g}>{g}</option>)}</select>
            <button title="Remove passenger" data-testid={`pax-remove-${i}`} disabled={t.passengers.length === 1} onClick={() => set('passengers', t.passengers.filter((_, j) => j !== i))} className="text-slate-400 hover:text-rose-300 disabled:opacity-30">✕</button>
          </div>
        ))}
        <button data-testid="add-pax" disabled={t.passengers.length >= MAX_PASSENGERS} className="mt-2.5 h-7 px-3 rounded-md border border-ocean-400/50 text-ocean-400 text-[11.5px] font-semibold hover:bg-ocean-500/15 disabled:opacity-40"
          onClick={() => set('passengers', [...t.passengers, { name: '', age: '', gender: 'Male', berth: 'No Preference', food: 'No Preference' }])}>+ Add passenger</button>
      </div>

      {/* ---------------- contact / bank / options */}
      <div className="card mt-3 p-3">
        <div className="sec">☰ Contact • Bank • Options</div>
        <div className="grid grid-cols-[1fr_1fr_auto_1fr] gap-2 mt-2 items-end">
          <div><span className="lbl">IRCTC ID (provider account)</span>
            <select data-testid="account" className={`inp ${err('accountRef') ? 'err' : ''}`} value={t.accountRef} onChange={(e) => set('accountRef', e.target.value)}>
              <option value="">- Select account -</option>
              {accounts.map((a) => <option key={a.id} value={a.accountRef} disabled={a.status !== 'ACTIVE'}>{a.accountRef}{a.status !== 'ACTIVE' ? ' (inactive)' : ''}</option>)}
            </select></div>
          <div><span className="lbl">Mobile (+91)</span><input data-testid="mobile" className={`inp ${err('mobile') ? 'err' : ''}`} maxLength={10} value={t.mobile} onChange={(e) => set('mobile', e.target.value.replace(/\D/g, ''))} placeholder="10-digit mobile" /></div>
          <span title="Used by the provider for booking SMS. Never used for OTP capture." className="h-8 w-8 grid place-items-center rounded-full bg-white/10 text-[12px] cursor-help">i</span>
          <div><span className="lbl">Max PT fare (₹)</span><input data-testid="maxfare" className={`inp ${err('maxFare') ? 'err' : ''}`} placeholder="Optional" value={t.maxFare} onChange={(e) => set('maxFare', e.target.value === '' ? '' : Number(e.target.value.replace(/[^\d.]/g, '')))} /></div>
        </div>
        <div className="grid grid-cols-2 gap-2 mt-2">
          <div><span className="lbl">Bank / Gateway</span>
            <select data-testid="gateway" className="inp" value={t.gateway} onChange={(e) => set('gateway', e.target.value)}>{GATEWAYS.map((g) => <option key={g}>{g}</option>)}</select></div>
          <div><span className="lbl">Alternate bank / gateway</span>
            <select data-testid="altgateway" className="inp" value={t.altGateway} onChange={(e) => set('altGateway', e.target.value)}>
              <option value="">- Select a Bank / Gateway -</option>{GATEWAYS.filter((g) => g !== t.gateway).map((g) => <option key={g}>{g}</option>)}
            </select></div>
        </div>
        <div className="grid grid-cols-2 gap-x-10 gap-y-2 mt-3 text-[12px]">
          <div className="flex items-center justify-between"><span>Auto upgradation</span><Toggle checked={t.autoUpgrade} onChange={(v) => set('autoUpgrade', v)} /></div>
          <div className="flex items-center justify-between"><span title="Dragon never solves CAPTCHAs. A run always pauses so you can type it yourself.">Fill captcha manually <span className="text-slate-400">(always on)</span></span><Toggle checked disabled onChange={() => {}} title="Human verification is never automated" /></div>
          <div className="flex items-center justify-between"><span>Travel insurance</span><YesNo testId="insurance" value={t.insurance} onChange={(v) => set('insurance', v)} /></div>
          <div className="flex items-center justify-between"><span>Food</span><YesNo value={t.food} onChange={(v) => set('food', v)} /></div>
          <div className="flex items-center justify-between"><span>Book only if confirmed berths available</span><Toggle testId="confirm-only" checked={t.confirmOnly} onChange={(v) => set('confirmOnly', v)} /></div>
        </div>
      </div>

      {/* ---------------- ticket config + actions */}
      <div className="grid grid-cols-[1fr_170px_170px_150px_auto] gap-2 items-end mt-3">
        <div><span className="lbl">Ticket_name</span><input data-testid="ticket-name" className={`inp ${err('ticketName') ? 'err' : ''}`} placeholder="e.g. bwn_kan_skhan" value={t.ticketName} onChange={(e) => set('ticketName', e.target.value)} /></div>
        <div><span className="lbl">Environment</span><select data-testid="env" className="inp" value={t.providerEnv} onChange={(e) => { set('providerEnv', e.target.value); setTrains(null); setAvl(null); }}>{PROVIDER_ENVS.map((x) => <option key={x}>{x}</option>)}</select></div>
        <div><span className="lbl">Engine</span><select className="inp" value={t.engine} onChange={(e) => set('engine', e.target.value)}>{ENGINES.map((x) => <option key={x}>{x}</option>)}</select></div>
        <div><span className="lbl">Mode</span><select data-testid="mode" className="inp" value={t.mode} onChange={(e) => set('mode', e.target.value)}>{MODES.map((x) => <option key={x}>{x}</option>)}</select></div>
        <div className="flex gap-2">
          <button data-testid="cancel" className="btn-ghost" onClick={props.onClose}>Cancel</button>
          <button data-testid="save" className="btn-primary" onClick={() => void save()}>SAVE</button>
          <button data-testid="launch" className="btn bg-gradient-to-r from-ocean-500 to-cyan-500 text-white shadow-[0_0_14px_rgba(56,214,232,.5)]" onClick={launch}>Launch</button>
        </div>
      </div>
      {issues.length > 0 && (
        <div className="mt-2 text-[11.5px] text-rose-300" data-testid="issues">{issues.map((i) => i.message).join(' · ')}</div>
      )}
    </Panel>
  );
}
