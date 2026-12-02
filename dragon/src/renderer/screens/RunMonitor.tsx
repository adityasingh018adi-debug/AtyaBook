import { useEffect, useRef, useState } from 'react';
import { call } from '../api';
import { StatusChip, useAction, useUi } from '../components/ui';
import { RunState } from '../../shared/types';

const STEP_LABELS = ['Validate fields', 'Validate journey', 'Availability', 'Passengers', 'Prepare request', 'Human verification', 'Fare summary', 'Payment approval', 'Submit booking', 'Confirmation', 'Save booking', 'PNR & ticket'];

export default function RunMonitor({ run, onClose, onHistory }: { run: RunState; onClose: () => void; onHistory: () => void }) {
  const [captcha, setCaptcha] = useState('');
  const [agree, setAgree] = useState(false);
  const [gw, setGw] = useState('');
  const logRef = useRef<HTMLDivElement>(null);
  const act = useAction();
  const { confirm } = useUi();
  const done = ['completed', 'failed', 'cancelled'].includes(run.status);
  useEffect(() => { logRef.current?.scrollTo(0, logRef.current.scrollHeight); }, [run.log.length]);
  useEffect(() => { if (run.status === 'waiting_captcha') setCaptcha(''); }, [run.captchaImage, run.status]);
  useEffect(() => { if (run.gatewayOptions?.length && !gw) setGw(run.gatewayOptions[0]); }, [run.gatewayOptions, gw]);
  const sandbox = run.environment === 'SANDBOX';
  const f = run.fareSummary;

  return (
    <div className="absolute inset-0 z-40 bg-black/45 flex items-center justify-center p-5" data-testid="run-monitor">
      <div className="panel pop w-[980px] h-full max-h-[820px] flex flex-col">
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-white/10">
          <div>
            <div className="text-[10px] tracking-[.2em] uppercase text-slate-400">Run · {run.runId}</div>
            <div className="text-[18px] font-extrabold">{run.ticketName} {sandbox && <span className="chip bg-amber-500/25 text-amber-200 ml-2 align-middle">SANDBOX – NO REAL TICKET</span>}</div>
          </div>
          <div className="flex items-center gap-3 text-[11.5px]">
            <span>Railway: <StatusChip s={run.bookingStatus} /></span>
            <span>Payment: <StatusChip s={run.paymentStatus} /></span>
            <button aria-label="Close" onClick={onClose} className="text-slate-400 hover:text-white text-lg px-1" title={done ? 'Close' : 'Hide (run continues)'}>×</button>
          </div>
        </div>

        <div className="grid grid-cols-[220px_1fr] min-h-0 flex-1">
          <ol className="p-4 space-y-1 border-r border-white/10 overflow-auto">
            {STEP_LABELS.map((l, i) => {
              const state = i < run.stepIndex || (i === run.stepIndex && run.status === 'completed') ? 'done' : i === run.stepIndex ? (run.status === 'failed' ? 'fail' : run.status === 'cancelled' ? 'stop' : 'cur') : 'todo';
              return (
                <li key={l} className={`flex items-center gap-2 text-[12px] rounded-md px-2 py-1 ${state === 'cur' ? 'bg-ocean-500/25 text-white font-bold' : state === 'done' ? 'text-emerald-300' : state === 'fail' ? 'text-rose-300 font-bold' : state === 'stop' ? 'text-amber-300' : 'text-slate-500'}`}>
                  <span className="w-5 text-center">{state === 'done' ? '✓' : state === 'fail' ? '✖' : state === 'stop' ? '■' : state === 'cur' ? '●' : i + 1}</span>{l}
                </li>
              );
            })}
          </ol>

          <div className="p-4 flex flex-col min-h-0 gap-3 overflow-auto">
            {run.status === 'waiting_review' && (
              <div className="card p-4 border-ocean-400/50">
                <div className="sec mb-1">Step review</div>
                <div className="text-[12.5px]">Availability: <b>{run.availability?.status}</b> · base fare ₹{run.availability?.fare}/passenger. Continue to prepare the booking?</div>
                <div className="flex gap-2 mt-3"><button className="btn-primary" onClick={() => act(() => call('runs.review', run.runId, true))}>Continue</button><button className="btn-ghost" onClick={() => act(() => call('runs.review', run.runId, false))}>Stop</button></div>
              </div>
            )}

            {run.status === 'waiting_captcha' && run.captchaImage && (
              <form className="card p-4 border-amber-400/50" data-testid="captcha-box" onSubmit={(e) => { e.preventDefault(); if (captcha.trim()) void act(() => call('runs.captcha', run.runId, captcha)); }}>
                <div className="sec text-amber-300 mb-1">Human verification required</div>
                <div className="text-[12px] text-slate-300 mb-3">The provider asks a person to confirm this booking. Type the characters exactly as shown. Dragon PRO never reads or solves this automatically.</div>
                <div className="flex items-center gap-3">
                  <img src={run.captchaImage} alt="verification challenge" className="h-[50px] rounded-md" data-testid="captcha-img" />
                  <input data-testid="captcha-input" autoFocus className="inp w-44 h-10 text-[16px] font-bold tracking-widest uppercase" value={captcha} onChange={(e) => setCaptcha(e.target.value)} />
                  <button data-testid="captcha-submit" className="btn-primary h-10">Verify</button>
                </div>
              </form>
            )}

            {f && (run.status === 'waiting_payment' || run.stepIndex >= 6) && (
              <div className={`card p-4 ${run.status === 'waiting_payment' ? 'border-ocean-400/60' : ''}`} data-testid="fare-box">
                <div className="sec mb-2">Fare & payment summary</div>
                <div className="grid grid-cols-4 gap-x-6 gap-y-1 text-[12px]">
                  <span className="text-slate-400">Base fare</span><span>₹{f.base.toFixed(2)}</span>
                  <span className="text-slate-400">Reservation</span><span>₹{f.reservation.toFixed(2)}</span>
                  <span className="text-slate-400">Superfast</span><span>₹{f.superfast.toFixed(2)}</span>
                  <span className="text-slate-400">Tatkal charge</span><span>₹{f.tatkal.toFixed(2)}</span>
                  <span className="text-slate-400">GST</span><span>₹{f.gst.toFixed(2)}</span>
                  <span className="text-slate-400">Convenience fee</span><span>₹{f.convenience.toFixed(2)}</span>
                  <span className="text-slate-400">Insurance</span><span>₹{f.insurance.toFixed(2)}</span>
                  <span className="text-slate-400">Passengers</span><span>{f.passengers}</span>
                </div>
                <div className="flex items-end justify-between mt-3 pt-3 border-t border-white/10">
                  <div><div className="text-[10px] uppercase text-slate-400">Total payable</div><div className="text-[24px] font-black text-cyanx" data-testid="fare-total">₹{f.total.toFixed(2)}</div></div>
                  {run.status === 'waiting_payment' && (
                    <div className="flex flex-col items-end gap-2">
                      <div className="flex items-center gap-2">
                        <span className="lbl mb-0">Pay with</span>
                        <select data-testid="pay-gateway" className="inp w-52" value={gw} onChange={(e) => setGw(e.target.value)}>{run.gatewayOptions?.map((g, i) => <option key={g} value={g}>{g}{i === 1 ? ' (alternate)' : ''}</option>)}</select>
                      </div>
                      <label className="flex items-center gap-2 text-[11.5px]"><input data-testid="pay-agree" type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I authorize a payment of ₹{f.total.toFixed(2)} {sandbox ? '(sandbox – no money moves)' : ''}</label>
                      <div className="flex gap-2">
                        <button className="btn-ghost" onClick={() => act(() => call('runs.payment', run.runId, false))}>Decline</button>
                        <button data-testid="pay-approve" className="btn-ok" disabled={!agree} onClick={() => { setAgree(false); void act(() => call('runs.payment', run.runId, true, gw)); }}>Approve & pay</button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {run.status === 'completed' && run.pnr && (
              <div className={`card p-4 ${sandbox ? 'border-amber-400/50' : 'border-emerald-400/60'}`} data-testid="pnr-box">
                <div className="text-[10px] uppercase tracking-widest text-slate-400">{sandbox ? 'Sandbox test PNR – not a real ticket' : 'PNR (confirmed by provider)'}</div>
                <div className="text-[30px] font-black tracking-wider text-white" data-testid="pnr">{run.pnr}</div>
                <div className="text-[12px] mt-1">Status <StatusChip s={run.bookingStatus} /></div>
                {run.berths && <div className="flex flex-wrap gap-2 mt-2">{run.berths.map((b, i) => <span key={i} className="chip bg-white/10 text-white text-[11px]">{b.passenger}: {b.status}{b.coach ? ` ${b.coach}/${b.berth}` : ''}</span>)}</div>}
                <div className="flex gap-2 mt-3">
                  <button className="btn-primary" onClick={() => act(() => call('history.ticketPdf', run.booking!.bookingId), (p) => p ? `Ticket saved: ${p}` : null)}>Download ticket (PDF)</button>
                  <button className="btn-ghost" onClick={onHistory}>Open history</button>
                </div>
              </div>
            )}
            {(run.status === 'failed' || run.status === 'cancelled') && (
              <div className="card p-3 border-rose-400/50 text-[12.5px]" data-testid="run-error"><b className="text-rose-300">{run.status === 'failed' ? 'Run failed' : 'Run stopped'}:</b> {run.error}</div>
            )}

            <div ref={logRef} className="card p-3 font-mono text-[11px] leading-relaxed overflow-auto min-h-[140px] flex-1" data-testid="run-log">
              {run.log.map((l, i) => (
                <div key={i} className={l.level === 'error' ? 'text-rose-300' : l.level === 'warn' ? 'text-amber-200' : l.level === 'ok' ? 'text-emerald-300' : 'text-slate-300'}>
                  <span className="text-slate-500">{new Date(l.t).toLocaleTimeString('en-GB')}</span> {l.msg}
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              {!done && <button data-testid="run-cancel" className="btn-danger" onClick={async () => { if (await confirm('Cancel this run? Any captured payment will be refunded.', { danger: true })) void act(() => call('runs.cancel', run.runId)); }}>Cancel run</button>}
              <button className="btn-ghost" onClick={onClose}>{done ? 'Close' : 'Hide'}</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
