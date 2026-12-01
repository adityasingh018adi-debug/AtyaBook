import { useEffect, useState } from 'react';
import { call } from '../api';
import { Panel, StatusChip, useAction, useUi } from '../components/ui';
import { PROVIDER_ENVS, ProviderAccount } from '../../shared/types';

export default function IrctcId({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<ProviderAccount[]>([]);
  const [ref, setRef] = useState('');
  const [name, setName] = useState('');
  const [env, setEnv] = useState('SANDBOX');
  const [bulk, setBulk] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const act = useAction();
  const { confirm, toast } = useUi();
  const load = () => call<ProviderAccount[]>('accounts.list').then(setList);
  useEffect(() => { void load(); }, []);

  const add = async () => {
    if (bulk) {
      const refs = bulkText.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
      let ok = 0;
      for (const r of refs) { try { await call('accounts.add', { accountRef: r, environment: env }); ok++; } catch (e: any) { toast('err', `${r}: ${e.message}`); } }
      toast('ok', `${ok} account(s) added`); setBulkText('');
    } else {
      const r = await act(() => call('accounts.add', { accountRef: ref, displayName: name, environment: env }), 'Account added');
      if (r) { setRef(''); setName(''); }
    }
    void load();
  };
  const active = list.filter((a) => a.status === 'ACTIVE').length;

  return (
    <Panel testId="irctc" title="ADD IRCTC ID" onClose={onClose} width="w-[1000px]">
      <div className="text-[11.5px] text-sky-300/80 -mt-1 mb-3">Provider account references only. Dragon PRO never stores railway passwords, OTPs or session cookies — authorization is done by you on the provider&apos;s own login page.</div>
      <div className="grid grid-cols-[1fr_1fr_160px_auto] gap-2 items-end">
        {bulk ? (
          <div className="col-span-2"><span className="lbl">User IDs (one per line or comma separated)</span><textarea className="inp h-20 py-1.5" value={bulkText} onChange={(e) => setBulkText(e.target.value)} /></div>
        ) : (<>
          <div><span className="lbl">User ID</span><input data-testid="acc-ref" className="inp" placeholder="IRCTC username / account reference" value={ref} onChange={(e) => setRef(e.target.value)} /></div>
          <div><span className="lbl">Display name (optional)</span><input className="inp" placeholder="e.g. Office account" value={name} onChange={(e) => setName(e.target.value)} /></div>
        </>)}
        <div><span className="lbl">Environment</span><select data-testid="acc-env" className="inp" value={env} onChange={(e) => setEnv(e.target.value)}>{PROVIDER_ENVS.map((x) => <option key={x}>{x}</option>)}</select></div>
        <button data-testid="acc-add" className="btn-primary h-9 px-5" onClick={add}>Add IRCTC</button>
      </div>
      <label className="flex items-center gap-2 text-[12px] text-ocean-400 mt-2 cursor-pointer w-fit"><input type="checkbox" checked={bulk} onChange={(e) => setBulk(e.target.checked)} /> Add Bulk ID</label>

      <div className="card mt-3 overflow-hidden">
        <table className="w-full">
          <thead><tr>{['User ID', 'Environment', 'Connection', 'Integration health', 'Authorization', 'Status', 'Actions'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
          <tbody>
            {list.length === 0 && <tr><td className="td text-center text-slate-400" colSpan={7}>No accounts yet</td></tr>}
            {list.map((a) => (
              <tr key={a.id} data-testid="acc-row">
                <td className="td font-semibold">{a.accountRef}{a.displayName && <div className="text-[10.5px] text-slate-400">{a.displayName}</div>}</td>
                <td className="td text-[11px]">{a.environment}</td>
                <td className="td text-[11px]">{a.lastCheck ? <span className="text-emerald-300">Checked {new Date(a.lastCheck).toLocaleTimeString()}</span> : <span className="text-slate-400">Not checked</span>}</td>
                <td className="td text-[11px] max-w-[200px] truncate" title={a.health ?? ''}>{a.health ?? '—'}</td>
                <td className="td"><StatusChip s={a.authorization} /></td>
                <td className="td"><button title="Toggle active" onClick={() => act(() => call('accounts.update', a.id, { status: a.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' })).then(load)} className={`font-extrabold underline text-[11.5px] ${a.status === 'ACTIVE' ? 'text-emerald-400' : 'text-rose-300'}`}>{a.status}</button></td>
                <td className="td whitespace-nowrap space-x-1.5">
                  <button data-testid="acc-authorize" className="btn-primary btn-sm" disabled={busy === a.id} onClick={async () => {
                    if (a.environment === 'SANDBOX' && !(await confirm(`Authorize "${a.accountRef}" for the SANDBOX provider?`))) return;
                    setBusy(a.id!); await act(() => call('accounts.authorize', a.id), (r) => `Authorization: ${r}`); setBusy(null); void load();
                  }}>{a.environment === 'SANDBOX' ? 'Authorize' : 'Manual login'}</button>
                  <button className="btn-ghost btn-sm" disabled={busy === a.id} onClick={async () => { setBusy(a.id!); await act(() => call('accounts.check', a.id), 'Health check complete'); setBusy(null); void load(); }}>Check</button>
                  <button className="btn-danger btn-sm" onClick={async () => { if (await confirm(`Delete account ${a.accountRef}?`, { danger: true })) { await call('accounts.delete', a.id); void load(); } }}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex items-center gap-4 px-3 py-2.5 text-[11.5px] font-bold border-t border-white/[.06]">
          <span>Total IDs: <span className="chip bg-yellow-400 text-navy-900">{list.length}</span></span>
          <span>Active IDs: <span className="chip bg-emerald-400 text-navy-900">{active}</span></span>
          <span>DeActive: <span className="chip bg-rose-300 text-navy-900">{list.length - active}</span></span>
        </div>
      </div>
    </Panel>
  );
}
