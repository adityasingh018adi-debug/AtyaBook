import { useEffect, useState } from 'react';
import { call } from '../api';
import { BookingRecord, LicenseInfo, TicketConfig } from '../../shared/types';
import type { Screen } from '../App';

export default function Home({ user, go, refreshKey }: { user: string; go: (s: Screen) => void; refreshKey: number }) {
  const [t, setT] = useState<TicketConfig[]>([]);
  const [b, setB] = useState<BookingRecord[]>([]);
  const [lic, setLic] = useState<LicenseInfo | null>(null);
  const [acc, setAcc] = useState(0);
  useEffect(() => {
    void call('tickets.list').then(setT); void call('history.list').then(setB);
    void call('license.info').then(setLic); void call('accounts.list').then((a: any[]) => setAcc(a.length));
  }, [refreshKey]);
  const stat = (label: string, v: React.ReactNode, s: Screen, color: string) => (
    <button onClick={() => go(s)} className="card px-5 py-4 text-left hover:border-ocean-400/60 transition w-48">
      <div className="text-[10px] uppercase tracking-widest text-slate-400">{label}</div>
      <div className={`text-[28px] font-extrabold ${color}`}>{v}</div>
    </button>
  );
  return (
    <div className="pop text-center" data-testid="home">
      <div className="text-[13px] text-sky-100/80">Welcome back, <b>{user}</b></div>
      <div className="text-[40px] font-black tracking-wider drop-shadow-lg">DRAGON PRO</div>
      <div className="text-sky-100/80 text-[13px] mb-6">Railway booking desktop assistant · sandbox-first · authorized integrations only</div>
      <div className="flex gap-3 justify-center">
        {stat('Saved tickets', t.length, 'book', 'text-white')}
        {stat('Bookings', b.filter((x) => x.pnr).length, 'history', 'text-emerald-300')}
        {stat('Provider IDs', acc, 'irctc', 'text-cyanx')}
        {stat('Credits', lic ? lic.credits : '—', 'tokens', 'text-amber-300')}
      </div>
      <button className="btn-primary h-10 px-6 mt-7 text-[14px]" onClick={() => go('new')}>+ New Ticket</button>
      <div className="text-[11px] text-sky-100/60 mt-3">Ctrl+N new ticket · Esc closes a panel</div>
    </div>
  );
}
