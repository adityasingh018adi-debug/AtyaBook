import { useEffect, useState } from 'react';
import { call } from '../api';
import { Panel, StatusChip, useAction, useUi } from '../components/ui';
import { LicenseInfo } from '../../shared/types';

export default function Tokens({ onClose }: { onClose: () => void }) {
  const [lic, setLic] = useState<LicenseInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const act = useAction();
  const { confirm } = useUi();
  const load = () => call<LicenseInfo>('license.info').then(setLic);
  useEffect(() => { void load(); }, []);
  const pct = lic && lic.credits + lic.used > 0 ? Math.round((lic.credits / (lic.credits + lic.used)) * 100) : 0;
  const box = (label: string, v: React.ReactNode, testId?: string) => (
    <div className="card px-4 py-3"><div className="text-[10px] uppercase tracking-widest text-slate-300">{label}</div><div className="text-[17px] font-bold mt-1" data-testid={testId}>{v}</div></div>
  );
  return (
    <Panel testId="tokens" kicker="Subscription" title="TOKENS" onClose={onClose} width="w-[860px]" right={<span className="chip bg-ocean-500 text-white rounded-full px-3 py-1">App</span>}>
      <span className="chip bg-ocean-500 text-white rounded-full px-3">LICENCE</span>
      <div className="text-[16px] font-bold mt-2">Application credits</div>
      <div className="text-[11.5px] text-sky-300/80">Live (authorized API) bookings consume 1 credit. Sandbox runs are free. No credentials or session tokens are shown here.</div>
      {lic && (
        <>
          <div className="grid grid-cols-3 gap-2.5 mt-4">
            {box('Account ID', lic.accountId, 'lic-account')}
            {box('Subscription', <StatusChip s={lic.subscription} />)}
            {box('Licence status', <StatusChip s={lic.licenseStatus} />, 'lic-status')}
            {box('Credits available', <span className="text-emerald-300">{lic.credits}</span>)}
            {box('Credits used', lic.used)}
            {box('Expiry date', lic.expiry ?? '—')}
          </div>
          <div className="card mt-3 p-4">
            <div className="flex justify-between text-[11px] text-slate-300 mb-1.5"><span>Remaining</span><span>{pct}%</span></div>
            <div className="h-3 rounded-full bg-white/10 overflow-hidden"><div className="h-full bg-gradient-to-r from-cyan-400 to-ocean-500 transition-all" style={{ width: pct + '%' }} /></div>
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-2 mt-4">
        <button className="btn bg-indigo-500 hover:bg-indigo-400 text-white" disabled={checking} onClick={async () => { setChecking(true); await act(() => load(), 'Licence checked'); setChecking(false); }}>Check licence</button>
        <button className="btn-ghost" onClick={() => act(() => load(), 'Refreshed')}>Refresh</button>
        <button className="btn-ghost" onClick={() => act(() => call('license.export'), (p) => p ? `Licence exported to ${p}` : null)}>Export</button>
        <button className="btn-ghost" onClick={async () => { const r = await act(() => call('license.import'), (r) => r ? 'Licence installed' : null); if (r) setLic(r); }}>Import</button>
        {lic && lic.licenseStatus !== 'MISSING' && <button className="btn-danger" onClick={async () => { if (await confirm('Remove the installed licence?', { danger: true })) { await call('license.remove'); void load(); } }}>Remove licence</button>}
      </div>
      <div className="card mt-4 p-3">
        <div className="sec mb-2">Cleanup</div>
        <div className="flex gap-2">
          <button className="btn-ghost" onClick={() => act(() => call('data.clearCache'), (n) => `Application cache cleared (${n})`)}>Clear application cache</button>
          <button className="btn-ghost" onClick={async () => { if (await confirm('Clear temporary form drafts?')) await act(() => call('data.clearForms'), 'Temporary forms cleared'); }}>Clear temporary forms</button>
          <button className="btn-ghost" onClick={async () => { if (await confirm('Clear completed run history?')) await act(() => call('data.clearRuns'), (n) => `${n} completed run(s) cleared`); }}>Clear completed run history</button>
        </div>
      </div>
    </Panel>
  );
}
