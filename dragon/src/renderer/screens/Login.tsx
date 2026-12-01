import { useState } from 'react';
import { call } from '../api';
import { DragonMark } from '../components/Logo';

export default function Login({ hasUser, onDone }: { hasUser: boolean; onDone: (u: string) => void }) {
  const [u, setU] = useState('');
  const [p, setP] = useState('');
  const [p2, setP2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      if (!hasUser) {
        if (p !== p2) throw new Error('Passwords do not match');
        await call('auth.setup', u.trim(), p); onDone(u.trim());
      } else if (await call<boolean>('auth.login', u.trim(), p)) onDone(u.trim());
      else throw new Error('Invalid username or password');
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="flex-1 grid place-items-center">
      <form onSubmit={submit} className="panel pop w-[380px] p-7" data-testid="login">
        <div className="flex flex-col items-center mb-5">
          <DragonMark size={64} />
          <div className="mt-3 text-[22px] font-extrabold tracking-wider">DRAGON <span className="chip bg-emerald-500 text-white rounded-full px-2 text-[11px] align-middle">PRO</span></div>
          <div className="text-[12px] text-slate-400 mt-1">{hasUser ? 'Sign in to continue' : 'First run – create the administrator account'}</div>
        </div>
        <label className="lbl">Username</label>
        <input data-testid="login-user" className="inp mb-3" autoFocus value={u} onChange={(e) => setU(e.target.value)} />
        <label className="lbl">Password</label>
        <input data-testid="login-pass" type="password" className="inp mb-3" value={p} onChange={(e) => setP(e.target.value)} />
        {!hasUser && (<><label className="lbl">Confirm password</label><input data-testid="login-pass2" type="password" className="inp mb-3" value={p2} onChange={(e) => setP2(e.target.value)} /></>)}
        {err && <div className="text-rose-300 text-[12px] mb-3" data-testid="login-error">{err}</div>}
        <button data-testid="login-submit" disabled={busy} className="btn-primary w-full h-9">{hasUser ? 'Login' : 'Create account'}</button>
        <div className="text-[10.5px] text-slate-500 mt-4 text-center">Local account · password hashed with scrypt · data encrypted at rest</div>
      </form>
    </div>
  );
}
