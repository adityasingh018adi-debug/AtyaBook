import { useEffect, useState } from 'react';
import { call, on } from '../api';
import { Panel, useAction } from '../components/ui';
import { DragonMark } from '../components/Logo';
import { AppInfo } from '../../shared/types';

export function About({ info, onClose }: { info: AppInfo; onClose: () => void }) {
  const [upd, setUpd] = useState<any>(null);
  const act = useAction();
  useEffect(() => on('update:status', setUpd), []);
  return (
    <Panel testId="about" title="ABOUT DRAGON PRO" onClose={onClose} width="w-[620px]">
      <div className="flex gap-4 items-center">
        <DragonMark size={72} />
        <div>
          <div className="text-[22px] font-black">Dragon PRO</div>
          <div className="text-[13px]">Version <b data-testid="version">{info.version}</b></div>
          <div className="text-[11.5px] text-slate-400">Railway booking desktop assistant · Electron · React · SQLite</div>
        </div>
      </div>
      <div className="card p-3 mt-4 text-[12px] space-y-1">
        <div><span className="text-slate-400">Data folder:</span> {info.dataDir}</div>
        <div><span className="text-slate-400">Encryption:</span> {info.encryption}</div>
        <div><span className="text-slate-400">Logs:</span> {info.logDir}</div>
      </div>
      <div className="flex gap-2 mt-4 flex-wrap">
        <button className="btn-primary" onClick={() => act(() => call('update.check'), (r: any) => r.status === 'dev' ? r.message : `Latest: ${r.version}`)}>Check for updates</button>
        {upd?.status === 'available' && <button className="btn-ok" onClick={() => act(() => call('update.download'), 'Downloading update…')}>Download {upd.version}</button>}
        {upd?.status === 'downloading' && <span className="text-[12px] self-center">Downloading… {upd.percent}%</span>}
        {upd?.status === 'downloaded' && <button className="btn-ok" onClick={() => call('update.install')}>Restart & install</button>}
        <button className="btn-ghost" onClick={() => call('app.openFolder', 'data')}>Open data folder</button>
      </div>
      <div className="text-[11px] text-slate-400 mt-4 leading-relaxed">
        Dragon PRO does not scrape or automate the IRCTC website, never solves CAPTCHAs, and does not use proxies or other techniques to evade anti-bot controls.
        Live bookings require an authorized railway API. Until then, the app runs in SANDBOX mode, which issues test PNRs starting with “SBX” that are not valid for travel.
      </div>
    </Panel>
  );
}

export function Logs({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('');
  const load = () => call<string>('app.logs').then(setText);
  useEffect(() => { void load(); }, []);
  return (
    <Panel testId="logs" title="ERROR LOGS" kicker="Diagnostics" onClose={onClose} width="w-[1000px]"
      right={<><button className="btn-ghost btn-sm" onClick={load}>Refresh</button><button className="btn-ghost btn-sm" onClick={() => call('app.openFolder', 'logs')}>Open folder</button></>}>
      <pre className="card p-3 text-[11px] font-mono whitespace-pre-wrap max-h-[60vh] overflow-auto select-text">
        {text.split('\n').map((l, i) => <div key={i} className={l.includes('[ERROR]') ? 'text-rose-300' : l.includes('[WARN]') ? 'text-amber-200' : 'text-slate-300'}>{l}</div>)}
      </pre>
    </Panel>
  );
}

export function Backups({ info, onClose }: { info: AppInfo; onClose: () => void }) {
  const [list, setList] = useState<{ file: string; size: number; time: string }[]>([]);
  const act = useAction();
  const load = () => call('data.backups').then(setList);
  useEffect(() => { void load(); }, []);
  return (
    <Panel testId="backups" title="BACKUPS" kicker="Automatic encrypted snapshots" onClose={onClose} width="w-[720px]"
      right={<><button className="btn-primary btn-sm" onClick={() => act(() => call('data.backupNow'), (f) => `Backup ${f} created`).then(load)}>Backup now</button><button className="btn-ghost btn-sm" onClick={() => call('app.openFolder', 'backups')}>Open folder</button></>}>
      <div className="text-[11.5px] text-slate-400 mb-2">{info.backupDir}</div>
      <div className="card">
        {list.map((b) => <div key={b.file} className="flex justify-between px-3 py-2 text-[12px] border-t border-white/[.06] first:border-0"><span className="font-mono">{b.file}</span><span className="text-slate-400">{(b.size / 1024).toFixed(1)} KB · {new Date(b.time).toLocaleString()}</span></div>)}
        {list.length === 0 && <div className="p-3 text-[12px] text-slate-400">No backups yet</div>}
      </div>
      <div className="text-[11px] text-slate-400 mt-3">To restore: close Dragon PRO, copy a backup over <code>dragon.db.enc</code> in the data folder, and start again. Backups can only be opened on this Windows account (key protected by DPAPI).</div>
    </Panel>
  );
}
