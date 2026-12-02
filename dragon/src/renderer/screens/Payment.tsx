import { useEffect, useState } from 'react';
import { call } from '../api';
import { Panel, StatusChip, useAction, useUi } from '../components/ui';
import { GATEWAYS, PaymentMethod, PaymentRecord } from '../../shared/types';

export default function Payment({ onClose, refreshKey }: { onClose: () => void; refreshKey: number }) {
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [gw, setGw] = useState<string>('SANDBOX');
  const [backup, setBackup] = useState<string>('');
  const [sel, setSel] = useState<number | null>(null);
  const [tab, setTab] = useState<'methods' | 'txns'>('methods');
  const act = useAction();
  const { confirm } = useUi();
  const load = async () => { setMethods(await call('paymethods.list')); setPayments(await call('payments.list')); };
  useEffect(() => { void load(); }, [refreshKey]);

  return (
    <Panel testId="payment" kicker="Payouts" title="PAYMENT METHODS" onClose={onClose} width="w-[900px]"
      right={<div className="flex rounded-lg overflow-hidden border border-white/15 text-[11.5px] font-bold">
        <button onClick={() => setTab('methods')} className={`px-3 py-1 ${tab === 'methods' ? 'bg-ocean-500' : ''}`}>Methods</button>
        <button data-testid="tab-txns" onClick={() => setTab('txns')} className={`px-3 py-1 ${tab === 'txns' ? 'bg-ocean-500' : ''}`}>Transactions ({payments.length})</button>
      </div>}>
      {tab === 'methods' ? (<>
        <div className="grid grid-cols-2 gap-3">
          <div><span className="lbl">Gateway</span><select data-testid="pm-gateway" className="inp" value={gw} onChange={(e) => setGw(e.target.value)}>{GATEWAYS.map((g) => <option key={g}>{g}</option>)}</select></div>
          <div><span className="lbl">Backup</span><select className="inp" value={backup} onChange={(e) => setBackup(e.target.value)}><option value="">— none —</option>{GATEWAYS.filter((g) => g !== gw).map((g) => <option key={g}>{g}</option>)}</select></div>
        </div>
        <div className="sec mt-4 mb-2">Profile actions</div>
        <div className="space-y-2">
          <button data-testid="pm-save" className="btn-primary w-full h-9" onClick={async () => { await act(() => call('paymethods.save', { id: sel ?? undefined, gateway: gw, backup, active: true }), 'Payment method saved'); setSel(null); void load(); }}>{sel ? 'Update' : 'Save'}</button>
          <button className="btn-danger w-full h-9" disabled={!sel} onClick={async () => { if (sel && await confirm('Delete selected method?', { danger: true })) { await call('paymethods.delete', sel); setSel(null); void load(); } }}>Delete</button>
          <button className="btn-danger w-full h-9" onClick={async () => { if (await confirm('Delete all payment methods?', { danger: true })) { await call('paymethods.deleteAll'); setSel(null); void load(); } }}>Delete all</button>
        </div>
        <div className="card mt-4 p-3">
          <div className="sec mb-2">Saved methods</div>
          {methods.length === 0 && <div className="text-[12px] text-slate-400">No saved methods</div>}
          {methods.map((m) => (
            <button key={m.id} data-testid="pm-row" onClick={() => { setSel(m.id!); setGw(m.gateway); setBackup(m.backup); }}
              className={`w-full flex justify-between items-center rounded-md px-3 py-2.5 mb-1.5 text-[12px] font-semibold ${sel === m.id ? 'bg-ocean-500/25 border border-ocean-400/50' : 'bg-navy-800/80 border border-transparent'}`}>
              <span>{m.gateway}{m.backup && <span className="text-slate-400 font-normal"> · backup {m.backup}</span>}</span>
              <span className={m.active ? 'text-emerald-300' : 'text-slate-400'}>{m.active ? 'Active' : 'Inactive'}</span>
            </button>
          ))}
        </div>
        <div className="text-[11px] text-slate-400 mt-3">Payments are always approved explicitly by you during a run. Razorpay keys are configured in Settings → Application preferences.</div>
      </>) : (
        <div className="card overflow-auto max-h-[60vh]">
          <table className="w-full">
            <thead><tr>{['#', 'Gateway', 'Transaction ref', 'Booking ref', 'Amount', 'Payment status', 'Refund status', 'Time'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>
              {payments.length === 0 && <tr><td colSpan={8} className="td text-center text-slate-400">No payment transactions yet</td></tr>}
              {payments.map((p) => (
                <tr key={p.id} data-testid="txn-row">
                  <td className="td">{p.id}</td><td className="td">{p.gateway}</td><td className="td font-mono text-[11px]">{p.txnRef}</td><td className="td font-mono text-[11px]">{p.bookingRef}</td>
                  <td className="td font-bold">₹{p.amount.toFixed(2)}</td><td className="td"><StatusChip s={p.status} /></td><td className="td"><StatusChip s={p.refundStatus} /></td>
                  <td className="td text-[11px] text-slate-400">{p.createdAt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
