import { useEffect, useState } from 'react';
import { call } from '../api';
import { Field, Panel, Toggle, useAction } from '../components/ui';
import { AppSettings } from '../../shared/types';

function useSettings() {
  const [s, setS] = useState<AppSettings | null>(null);
  useEffect(() => { void call<AppSettings>('settings.get').then(setS); }, []);
  return [s, setS] as const;
}

export function Preferences({ onClose }: { onClose: () => void }) {
  const [s, setS] = useSettings();
  const [apiKey, setApiKey] = useState('');
  const [rzSecret, setRzSecret] = useState('');
  const [pw, setPw] = useState({ old: '', n1: '', n2: '' });
  const act = useAction();
  if (!s) return null;
  const save = async () => {
    const secrets: Record<string, string> = {};
    if (apiKey) secrets.apiKey = apiKey;
    if (rzSecret) secrets.razorpaySecret = rzSecret;
    const r = await act(() => call<AppSettings>('settings.save', s, secrets), 'Preferences saved');
    if (r) { setS(r); setApiKey(''); setRzSecret(''); }
  };
  return (
    <Panel testId="prefs" kicker="Settings" title="APPLICATION PREFERENCES" onClose={onClose} width="w-[880px]">
      <div className="grid grid-cols-2 gap-3">
        <div className="card p-3.5 space-y-2.5">
          <div className="sec">General</div>
          <div className="flex justify-between items-center text-[12.5px]"><span>Confirm before every launch</span><Toggle checked={s.confirmBeforeLaunch} onChange={(v) => setS({ ...s, confirmBeforeLaunch: v })} /></div>
          <div className="flex justify-between items-center text-[12.5px]"><span>Check for updates on start</span><Toggle checked={s.autoCheckUpdates} onChange={(v) => setS({ ...s, autoCheckUpdates: v })} /></div>
          <Field label="Update channel"><select className="inp" value={s.updateChannel} onChange={(e) => setS({ ...s, updateChannel: e.target.value as any })}><option value="stable">stable</option><option value="beta">beta</option></select></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Auto-backup every (hours)"><input className="inp" type="number" min={1} max={168} value={s.autoBackupHours} onChange={(e) => setS({ ...s, autoBackupHours: Number(e.target.value) || 6 })} /></Field>
            <Field label="Backups to keep"><input className="inp" type="number" min={1} max={100} value={s.backupsToKeep} onChange={(e) => setS({ ...s, backupsToKeep: Number(e.target.value) || 10 })} /></Field>
          </div>
        </div>
        <div className="card p-3.5 space-y-2.5">
          <div className="sec">Authorized railway API</div>
          <div className="text-[11px] text-slate-400">Only for an API you are authorized to use (e.g. an IRCTC-approved partner/agent API). Leave empty to stay in sandbox.</div>
          <Field label="Base URL (https)"><input data-testid="api-base" className="inp" placeholder="https://api.your-authorized-provider.in" value={s.authorizedApi.baseUrl} onChange={(e) => setS({ ...s, authorizedApi: { ...s.authorizedApi, baseUrl: e.target.value.trim() } })} /></Field>
          <Field label={`API key ${s.authorizedApi.apiKeySet ? '(stored – leave blank to keep)' : ''}`}><input className="inp" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={s.authorizedApi.apiKeySet ? '••••••••' : 'Paste API key'} /></Field>
          {s.authorizedApi.apiKeySet && <button className="btn-danger btn-sm" onClick={() => act(() => call('settings.save', s, { apiKey: '' }).then(setS), 'API key removed')}>Remove API key</button>}
        </div>
        <div className="card p-3.5 space-y-2.5">
          <div className="sec">Payment gateway – Razorpay</div>
          <Field label="Key ID"><input className="inp" placeholder="rzp_test_… or rzp_live_…" value={s.razorpay.keyId} onChange={(e) => setS({ ...s, razorpay: { ...s.razorpay, keyId: e.target.value.trim() } })} /></Field>
          <Field label={`Key secret ${s.razorpay.secretSet ? '(stored – leave blank to keep)' : ''}`}><input className="inp" type="password" value={rzSecret} onChange={(e) => setRzSecret(e.target.value)} placeholder={s.razorpay.secretSet ? '••••••••' : 'Key secret'} /></Field>
          <div className="text-[11px] text-slate-400">Secrets are stored only inside the encrypted database and are never shown again or exported.</div>
        </div>
        <div className="card p-3.5 space-y-2.5 col-span-2" data-testid="alert-prefs">
          <div className="sec">Reminders &amp; alerts</div>
          <div className="grid grid-cols-2 gap-x-8 gap-y-2.5 text-[12.5px]">
            <div className="flex justify-between items-center"><span>Remind me before a booking window opens</span><Toggle testId="alert-reminders" checked={s.alerts.bookingReminders} onChange={(v) => setS({ ...s, alerts: { ...s.alerts, bookingReminders: v } })} /></div>
            <div className="flex justify-between items-center gap-3"><span>Minutes before opening</span>
              <input data-testid="alert-lead" className="inp w-20" type="number" min={1} max={60} value={s.alerts.leadMinutes} onChange={(e) => setS({ ...s, alerts: { ...s.alerts, leadMinutes: Math.round(Number(e.target.value)) || 1 } })} /></div>
            <div className="flex justify-between items-center"><span>Alert when a run needs me (verification, payment)</span><Toggle checked={s.alerts.runAlerts} onChange={(v) => setS({ ...s, alerts: { ...s.alerts, runAlerts: v } })} /></div>
            <div className="flex justify-between items-center"><span>Play a sound</span><Toggle checked={s.alerts.sound} onChange={(v) => setS({ ...s, alerts: { ...s.alerts, sound: v } })} /></div>
            <div className="flex justify-between items-center"><span>Windows notification</span><Toggle checked={s.alerts.desktop} onChange={(v) => setS({ ...s, alerts: { ...s.alerts, desktop: v } })} /></div>
            <div className="flex justify-between items-center"><span>Flash the taskbar button</span><Toggle checked={s.alerts.flash} onChange={(v) => setS({ ...s, alerts: { ...s.alerts, flash: v } })} /></div>
          </div>
          <div className="flex items-center gap-3">
            <button data-testid="alert-test" className="btn-ghost shrink-0 whitespace-nowrap" onClick={() => act(() => call('alerts.test'))}>Test alert</button>
            <span className="text-[11px] text-slate-400">Reminders only tell you when to be ready. Dragon PRO never starts a booking by itself. Keep the app running (it can be minimized) to receive them.</span>
          </div>
        </div>
        <div className="card p-3.5 space-y-2.5">
          <div className="sec">Change login password</div>
          <input className="inp" type="password" placeholder="Current password" value={pw.old} onChange={(e) => setPw({ ...pw, old: e.target.value })} />
          <input className="inp" type="password" placeholder="New password (min 8)" value={pw.n1} onChange={(e) => setPw({ ...pw, n1: e.target.value })} />
          <input className="inp" type="password" placeholder="Repeat new password" value={pw.n2} onChange={(e) => setPw({ ...pw, n2: e.target.value })} />
          <button className="btn-ghost" onClick={async () => {
            if (pw.n1 !== pw.n2) return act(async () => { throw new Error('New passwords do not match'); });
            const ok = await act(() => call('auth.changePassword', pw.old, pw.n1), 'Password changed');
            if (ok) setPw({ old: '', n1: '', n2: '' });
          }}>Change password</button>
        </div>
      </div>
      <div className="flex justify-end gap-2 mt-4"><button className="btn-ghost" onClick={onClose}>Close</button><button data-testid="prefs-save" className="btn-primary" onClick={save}>Save preferences</button></div>
    </Panel>
  );
}

export function NetworkConfig({ onClose }: { onClose: () => void }) {
  const [s, setS] = useSettings();
  const act = useAction();
  if (!s) return null;
  const opt = (v: AppSettings['network']['mode'], title: string, sub: string) => (
    <label className={`card p-3 flex gap-3 cursor-pointer ${s.network.mode === v ? 'border-ocean-400/80 bg-ocean-500/10' : ''}`}>
      <input type="radio" checked={s.network.mode === v} onChange={() => setS({ ...s, network: { ...s.network, mode: v } })} />
      <div><div className="font-bold text-[13px]">{title}</div><div className="text-[11.5px] text-slate-400">{sub}</div></div>
    </label>
  );
  return (
    <Panel testId="network" kicker="Settings" title="NETWORK CONFIGURATION" onClose={onClose} width="w-[640px]">
      <div className="space-y-2">
        {opt('SYSTEM', 'Use Windows system settings (recommended)', 'Follows the proxy / VPN configured in Windows.')}
        {opt('DIRECT', 'Direct connection', 'Connect directly without any proxy.')}
        {opt('CORPORATE_PROXY', 'Approved corporate proxy', 'A single, fixed proxy required by your organisation network.')}
        {s.network.mode === 'CORPORATE_PROXY' && <Field label="Proxy URL"><input className="inp" placeholder="http://proxy.company.local:8080" value={s.network.proxyUrl} onChange={(e) => setS({ ...s, network: { ...s.network, proxyUrl: e.target.value.trim() } })} /></Field>}
      </div>
      <div className="text-[11px] text-slate-400 mt-3">Dragon PRO does not support rotating proxies, IP switching or any technique to evade a provider&apos;s rate-limits or anti-bot protection.</div>
      <div className="flex justify-end gap-2 mt-4"><button className="btn-ghost" onClick={onClose}>Close</button><button className="btn-primary" onClick={() => act(() => call('settings.save', s).then(setS), 'Network configuration applied')}>Apply</button></div>
    </Panel>
  );
}
