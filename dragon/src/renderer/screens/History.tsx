import { useEffect, useState } from 'react';
import { call } from '../api';
import { Empty, Panel, StatusChip, useAction, useUi } from '../components/ui';
import { BookingRecord } from '../../shared/types';

export default function History({ onClose, refreshKey }: { onClose: () => void; refreshKey: number }) {
  const [rows, setRows] = useState<BookingRecord[]>([]);
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const act = useAction();
  const { confirm } = useUi();
  const filter = { q: q.trim() || undefined, from: from || undefined, to: to || undefined };
  const load = () => call<BookingRecord[]>('history.list', filter).then(setRows);
  useEffect(() => { const h = setTimeout(load, 200); return () => clearTimeout(h); }, [q, from, to, refreshKey]);

  return (
    <Panel testId="history" kicker="Bookings" title="HISTORY" onClose={onClose} width="w-[1120px]">
      <div className="flex gap-2 items-end mb-3">
        <div className="flex-1"><span className="lbl">Search</span><input data-testid="hist-search" className="inp" placeholder="PNR, booking ID, train, passenger, ticket name…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div><span className="lbl">Journey from</span><input type="date" className="inp" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><span className="lbl">Journey to</span><input type="date" className="inp" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <button className="btn-ghost" onClick={() => { setQ(''); setFrom(''); setTo(''); }}>Reset</button>
        <button className="btn-primary" onClick={() => act(() => call('history.export', filter), (p) => p ? `Exported to ${p}` : null)}>Export CSV</button>
      </div>
      <div className="card overflow-auto max-h-[58vh]">
        <table className="w-full">
          <thead className="sticky top-0 bg-navy-850"><tr>{['ID', 'Ticket name', 'User ID', 'Train', 'From', 'To', 'Jrny date', 'Passengers', 'PNR', 'Booking', 'Payment', 'Bank/VPA', 'Fare', 'Ticket'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id} data-testid="hist-row">
                <td className="td font-mono text-[10.5px]">{b.bookingId}</td>
                <td className="td">{b.ticketName}</td>
                <td className="td">{b.accountRef}</td>
                <td className="td font-bold text-ocean-400" title={b.train}>{b.train.split(' ')[0]}</td>
                <td className="td font-bold">{b.from}</td><td className="td font-bold">{b.to}</td>
                <td className="td">{b.journeyDate}</td>
                <td className="td max-w-[150px] truncate" title={b.passengers}>{b.passengers}</td>
                <td className="td font-mono font-bold">{b.pnr ?? '—'}{b.environment === 'SANDBOX' && b.pnr && <div className="text-[9px] text-amber-300 font-sans">TEST · NOT VALID</div>}</td>
                <td className="td"><StatusChip s={b.bookingStatus} /></td>
                <td className="td"><StatusChip s={b.paymentStatus} /></td>
                <td className="td text-[11px]">{b.gateway}</td>
                <td className="td">₹{b.fare.toFixed(2)}</td>
                <td className="td">{b.pnr ? <button data-testid="hist-pdf" className="btn-primary btn-sm" onClick={() => act(() => call('history.ticketPdf', b.bookingId), (p) => p ? `Ticket saved: ${p}` : null)}>PDF</button> : <span className="text-slate-500 text-[11px]">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <Empty title="No bookings yet" sub="Successful PNRs will appear here automatically." />}
      </div>
      <button className="btn-danger mt-3" onClick={async () => { if (await confirm('Clear the entire booking history? (a backup is kept)', { danger: true, ok: 'Clear history' })) { await act(() => call('data.backupNow').then(() => call('history.clear')), 'History cleared'); void load(); } }}>Clear history</button>
    </Panel>
  );
}
