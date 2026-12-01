// The LAUNCH workflow. A run walks through 12 steps and pauses for a human at the
// verification (CAPTCHA) step and at the payment-approval step. Railway booking status
// and payment status are tracked separately; a booking is only ever reported as
// CONFIRMED when the provider's own status lookup says so.
import crypto from 'crypto';
import { EventEmitter } from 'events';
import { RunState, RunStepId, TicketConfig } from '../shared/types';
import { normalizeStation, trainNumber, validateTicket } from '../shared/validation';
import { Repo } from './repo';
import { LicenseManager } from './license';
import { BookingResult, FareBreakdown, RailwayProvider } from './providers/railway';
import { PaymentGateway } from './providers/payment';

export const STEPS: { id: RunStepId; label: string }[] = [
  { id: 'validate', label: 'Validate saved fields' },
  { id: 'journey', label: 'Validate journey' },
  { id: 'availability', label: 'Retrieve availability' },
  { id: 'passengers', label: 'Validate passengers' },
  { id: 'prepare', label: 'Prepare booking request' },
  { id: 'captcha', label: 'Human verification' },
  { id: 'fare', label: 'Fare & payment summary' },
  { id: 'payment', label: 'Payment approval' },
  { id: 'submit', label: 'Submit booking' },
  { id: 'confirm', label: 'Retrieve confirmation' },
  { id: 'save', label: 'Save booking' },
  { id: 'done', label: 'PNR & ticket' },
];

export interface WorkflowDeps {
  repo: Repo;
  license: LicenseManager;
  provider: (env: string) => RailwayProvider;
  gateway: (name: string) => PaymentGateway;
  log?: (level: string, msg: string) => void;
  today?: () => Date;
}

class Cancelled extends Error {}

interface Waiter<T> { resolve: (v: T) => void; reject: (e: Error) => void }

interface RunCtx {
  state: RunState;
  ticket: TicketConfig;
  captchaWaiter?: Waiter<string>;
  paymentWaiter?: Waiter<{ approve: boolean; gateway: string }>;
  reviewWaiter?: Waiter<boolean>;
  cancelled: boolean;
}

export class RunManager extends EventEmitter {
  private runs = new Map<string, RunCtx>();
  constructor(private deps: WorkflowDeps) { super(); }

  get(runId: string): RunState | undefined { return this.runs.get(runId)?.state; }
  list(): RunState[] { return [...this.runs.values()].map((r) => r.state); }

  start(ticketId: number): RunState {
    const ticket = this.deps.repo.getTicket(ticketId);
    if (!ticket) throw new Error('Ticket configuration not found – save it first');
    const active = [...this.runs.values()].find((r) => r.ticket.id === ticketId && ['running', 'waiting_captcha', 'waiting_payment', 'waiting_review'].includes(r.state.status));
    if (active) return active.state;
    const runId = 'RUN-' + Date.now().toString(36).toUpperCase() + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
    const ctx: RunCtx = {
      ticket, cancelled: false,
      state: { runId, ticketName: ticket.ticketName, step: 'validate', stepIndex: 0, status: 'running', log: [], environment: ticket.providerEnv, bookingStatus: 'NOT STARTED', paymentStatus: 'NOT STARTED' },
    };
    this.runs.set(runId, ctx);
    this.deps.repo.setTicketStatus(ticketId, 'RUNNING');
    void this.execute(ctx);
    return ctx.state;
  }

  submitCaptcha(runId: string, answer: string) {
    const c = this.must(runId);
    if (!c.captchaWaiter) throw new Error('This run is not waiting for verification');
    const w = c.captchaWaiter; c.captchaWaiter = undefined; w.resolve(answer);
  }

  decidePayment(runId: string, approve: boolean, gateway?: string) {
    const c = this.must(runId);
    if (!c.paymentWaiter) throw new Error('This run is not waiting for payment approval');
    const w = c.paymentWaiter; c.paymentWaiter = undefined; w.resolve({ approve, gateway: gateway || c.ticket.gateway });
  }

  continueReview(runId: string, ok: boolean) {
    const c = this.must(runId);
    if (!c.reviewWaiter) throw new Error('This run is not waiting for review');
    const w = c.reviewWaiter; c.reviewWaiter = undefined; w.resolve(ok);
  }

  cancel(runId: string) {
    const c = this.must(runId);
    c.cancelled = true;
    const err = new Cancelled('Cancelled by user');
    c.captchaWaiter?.reject(err); c.paymentWaiter?.reject(err); c.reviewWaiter?.reject(err);
    c.captchaWaiter = c.paymentWaiter = c.reviewWaiter = undefined;
  }

  private must(runId: string) { const c = this.runs.get(runId); if (!c) throw new Error('Run not found'); return c; }

  private emitUpdate(c: RunCtx) {
    this.emit('update', JSON.parse(JSON.stringify(c.state)) as RunState);
    const finished = ['completed', 'failed', 'cancelled'].includes(c.state.status);
    try { this.deps.repo.saveRun(c.state.runId, c.state.ticketName, c.state.status, c.state.log, finished); } catch { /* ignore */ }
  }

  private log(c: RunCtx, level: 'info' | 'warn' | 'error' | 'ok', msg: string) {
    c.state.log.push({ t: new Date().toISOString(), level, msg });
    this.deps.log?.(level === 'ok' ? 'info' : level, `[${c.state.runId}] ${msg}`);
    this.emitUpdate(c);
  }

  private step(c: RunCtx, id: RunStepId) {
    if (c.cancelled) throw new Cancelled('Cancelled by user');
    c.state.step = id; c.state.stepIndex = STEPS.findIndex((s) => s.id === id);
    c.state.status = 'running';
    this.log(c, 'info', `▶ ${STEPS[c.state.stepIndex].label}`);
  }

  private wait<T>(c: RunCtx, kind: 'captchaWaiter' | 'paymentWaiter' | 'reviewWaiter', status: RunState['status']): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      (c as any)[kind] = { resolve, reject };
      c.state.status = status;
      this.emitUpdate(c);
    });
  }

  private async execute(c: RunCtx) {
    const t = c.ticket;
    const repo = this.deps.repo;
    let provider: RailwayProvider;
    let paymentRow: number | null = null;
    let paid: { gateway: PaymentGateway; paymentId: string; amount: number } | null = null;
    let fare: FareBreakdown | null = null;
    try {
      // 1. validate saved fields
      this.step(c, 'validate');
      const issues = validateTicket(t, { forLaunch: true, today: this.deps.today?.() });
      if (issues.length) throw new Error('Validation failed: ' + issues.map((i) => i.message).join('; '));
      provider = this.deps.provider(t.providerEnv);
      this.log(c, 'ok', `Fields valid · environment ${provider.environment}`);
      if (provider.environment === 'SANDBOX') this.log(c, 'warn', 'SANDBOX mode – simulated railway & payment. No real ticket will be issued.');

      // 2. journey
      this.step(c, 'journey');
      const from = normalizeStation(t.from), to = normalizeStation(t.to), tn = trainNumber(t.train);
      const account = repo.listAccounts().find((a) => a.accountRef === t.accountRef);
      if (!account) throw new Error(`Provider account "${t.accountRef}" is not configured (IRCTC ID screen)`);
      if (account.status !== 'ACTIVE') throw new Error(`Provider account "${t.accountRef}" is inactive`);
      const acc = await provider.checkAccount(t.accountRef);
      if (acc.authorization !== 'AUTHORIZED') throw new Error(`Account "${t.accountRef}" is not authorized with the provider (${acc.authorization})`);
      const trains = await provider.searchTrains(from, to, t.date);
      const train = trains.find((x) => x.number === tn);
      if (!train) throw new Error(`Train ${tn} does not run ${from} → ${to} on ${t.date}`);
      if (!train.classes.includes(t.cls)) throw new Error(`Class ${t.cls} is not available on train ${tn} (has ${train.classes.join(', ')})`);
      this.log(c, 'ok', `${train.number} ${train.name} · dep ${train.departs} · arr ${train.arrives}`);

      // 3. availability
      this.step(c, 'availability');
      const av = await provider.availability(tn, from, to, t.date, t.cls, t.quota);
      c.state.availability = { status: av.status, fare: av.fare };
      this.log(c, av.status.startsWith('AVAILABLE') ? 'ok' : 'warn', `Availability ${av.status} · base fare ₹${av.fare}/passenger`);
      if (av.status === 'NOT AVAILABLE') throw new Error('No seats or waitlist available on this train/class/quota');
      if (t.confirmOnly && !av.status.startsWith('AVAILABLE')) throw new Error(`Stopped: "Book only if confirmed berths" is on and status is ${av.status}`);
      if (t.mode === 'Step review') {
        this.log(c, 'info', 'Step review: waiting for you to continue…');
        const ok = await this.wait<boolean>(c, 'reviewWaiter', 'waiting_review');
        if (!ok) throw new Cancelled('Stopped at review');
      }

      // 4. passengers
      this.step(c, 'passengers');
      this.log(c, 'ok', `${t.passengers.length} passenger(s): ${t.passengers.map((p) => `${p.name} (${p.age}${p.gender[0]})`).join(', ')}`);

      // 5. prepare
      this.step(c, 'prepare');
      if (provider.environment !== 'SANDBOX') { this.deps.license.consume(); this.log(c, 'info', 'Consumed 1 application credit'); }
      const prep = await provider.prepare({
        accountRef: t.accountRef, from, to, date: t.date, trainNumber: tn, cls: t.cls, quota: t.quota, passengers: t.passengers,
        mobile: t.mobile, autoUpgrade: t.autoUpgrade, insurance: t.insurance, confirmOnly: t.confirmOnly,
      });
      this.log(c, 'ok', `Booking request ${prep.requestId} prepared`);

      // 6. human verification – never automated
      this.step(c, 'captcha');
      if (prep.humanVerificationRequired) {
        c.state.captchaImage = prep.challengeImage;
        this.log(c, 'warn', 'Human verification required – please type the characters shown.');
        for (let attempt = 1; ; attempt++) {
          const answer = await this.wait<string>(c, 'captchaWaiter', 'waiting_captcha');
          c.state.status = 'running';
          const r = await provider.verifyHuman(prep.requestId, answer);
          if (r.ok) break;
          if (attempt >= 5) throw new Error('Human verification failed 5 times');
          c.state.captchaImage = r.newChallenge;
          this.log(c, 'warn', `Verification incorrect (attempt ${attempt}) – new challenge shown`);
        }
        c.state.captchaImage = undefined;
        this.log(c, 'ok', 'Human verification complete');
      } else this.log(c, 'info', 'Provider did not request human verification');

      // 7. fare summary
      this.step(c, 'fare');
      fare = await provider.fare(prep.requestId);
      c.state.fareSummary = fare;
      this.log(c, 'info', `Total fare ₹${fare.total.toFixed(2)} for ${fare.passengers} passenger(s)`);
      if (t.maxFare !== '' && t.maxFare != null && fare.total > Number(t.maxFare))
        throw new Error(`Total fare ₹${fare.total.toFixed(2)} exceeds your maximum permitted fare ₹${t.maxFare}`);

      // 8. explicit payment approval
      this.step(c, 'payment');
      c.state.gatewayOptions = [t.gateway, t.altGateway].filter(Boolean);
      for (;;) {
        this.log(c, 'warn', 'Waiting for your explicit payment approval…');
        const d = await this.wait<{ approve: boolean; gateway: string }>(c, 'paymentWaiter', 'waiting_payment');
        c.state.status = 'running';
        if (!d.approve) { c.state.paymentStatus = 'DECLINED BY USER'; throw new Cancelled('Payment declined by user – nothing was charged'); }
        if (!c.state.gatewayOptions.includes(d.gateway)) throw new Error('Gateway not allowed for this ticket');
        const gw = this.deps.gateway(d.gateway);
        const order = await gw.createOrder(fare.total, prep.requestId);
        paymentRow = repo.addPayment({ gateway: d.gateway, txnRef: order.orderId, bookingRef: prep.requestId, amount: fare.total, status: 'CREATED', refundStatus: 'NONE' });
        c.state.paymentStatus = 'PENDING';
        this.log(c, 'info', `Payment order ${order.orderId} created on ${d.gateway}`);
        const p = await gw.authorize(order, { description: `${t.ticketName} ${tn} ${from}-${to}`, mobile: t.mobile, method: d.gateway });
        if (p.status === 'CAPTURED' || p.status === 'AUTHORIZED') {
          repo.updatePayment(paymentRow, { status: p.status, txnRef: p.paymentId });
          c.state.paymentStatus = p.status === 'CAPTURED' ? 'PAID' : 'AUTHORIZED';
          paid = { gateway: gw, paymentId: p.paymentId, amount: fare.total };
          this.log(c, 'ok', `Payment ${p.paymentId} ${p.status.toLowerCase()} via ${d.gateway}`);
          break;
        }
        repo.updatePayment(paymentRow, { status: p.status === 'CANCELLED' ? 'CANCELLED' : 'FAILED' });
        c.state.paymentStatus = p.status;
        this.log(c, 'error', `Payment ${p.status.toLowerCase()}: ${p.message ?? ''}. You can retry or choose the alternate gateway.`);
      }

      // 9. submit
      this.step(c, 'submit');
      c.state.bookingStatus = 'SUBMITTED';
      const submitted = await provider.submit(prep.requestId, { gateway: paid.gateway.name, paymentId: paid.paymentId, amount: paid.amount });
      this.log(c, submitted.status === 'FAILED' ? 'error' : 'info', `Provider response: ${submitted.status}${submitted.message ? ' – ' + submitted.message : ''}`);

      // 10. retrieve actual confirmation from the provider
      this.step(c, 'confirm');
      let finalRes: BookingResult = submitted;
      if (submitted.status !== 'FAILED') {
        finalRes = await provider.bookingStatus(submitted.providerBookingId);
        if (finalRes.pnr !== submitted.pnr) throw new Error('Provider confirmation mismatch – booking NOT treated as confirmed. Check with provider.');
      }
      c.state.bookingStatus = finalRes.status;
      c.state.pnr = finalRes.pnr;
      c.state.berths = finalRes.berths;
      if (finalRes.status === 'FAILED') {
        this.log(c, 'error', 'Booking failed at provider – initiating refund');
        const rf = await paid.gateway.refund(paid.paymentId, paid.amount);
        repo.updatePayment(paymentRow!, { refundStatus: rf.status });
        c.state.paymentStatus = rf.status === 'REFUNDED' ? 'REFUNDED' : 'REFUND PENDING';
        this.log(c, 'warn', `Refund ${rf.refundId}: ${rf.status}`);
      } else this.log(c, 'ok', `Provider confirms ${finalRes.status} · PNR ${finalRes.pnr}`);

      // 11. save
      this.step(c, 'save');
      const sandbox = provider.environment === 'SANDBOX';
      const booking = repo.addBooking({
        bookingId: submitted.providerBookingId, ticketName: t.ticketName, accountRef: t.accountRef, from, to,
        train: `${train.number} ${train.name}`, journeyDate: t.date, passengers: t.passengers.map((p) => p.name).join(', '),
        pnr: finalRes.pnr, fare: fare.total, gateway: paid.gateway.name, bookingStatus: finalRes.status === 'FAILED' ? 'FAILED' : finalRes.status,
        paymentStatus: c.state.paymentStatus ?? '', environment: provider.environment,
        ticketJson: JSON.stringify({ sandbox, train, cls: t.cls, quota: t.quota, departs: train.departs, arrives: train.arrives, fare, berths: finalRes.berths, passengers: t.passengers, mobile: t.mobile }),
      });
      c.state.booking = booking;
      if (t.id) repo.setTicketStatus(t.id, finalRes.status === 'FAILED' ? 'FAILED' : 'BOOKED');
      this.log(c, 'ok', `Saved to history as ${booking.bookingId}`);

      // 12. done
      this.step(c, 'done');
      if (finalRes.status === 'FAILED') { c.state.status = 'failed'; c.state.error = finalRes.message ?? 'Booking failed'; }
      else { c.state.status = 'completed'; this.log(c, 'ok', `${sandbox ? 'SANDBOX TEST ' : ''}PNR ${finalRes.pnr} – ${finalRes.status}`); }
      this.emitUpdate(c);
    } catch (e: any) {
      const cancelled = e instanceof Cancelled;
      c.state.status = cancelled ? 'cancelled' : 'failed';
      c.state.error = e.message;
      if (c.state.bookingStatus === 'NOT STARTED' || c.state.bookingStatus === 'SUBMITTED') c.state.bookingStatus = cancelled ? 'CANCELLED' : 'NOT BOOKED';
      // money taken but no booking result → refund
      if (paid && !c.state.booking && !c.state.pnr) {
        try {
          const rf = await paid.gateway.refund(paid.paymentId, paid.amount);
          if (paymentRow) repo.updatePayment(paymentRow, { refundStatus: rf.status });
          c.state.paymentStatus = rf.status === 'REFUNDED' ? 'REFUNDED' : 'REFUND PENDING';
        } catch (re: any) { c.state.paymentStatus = 'REFUND FAILED – contact gateway'; this.log(c, 'error', 'Refund failed: ' + re.message); }
      }
      if (c.state.paymentStatus === 'NOT STARTED') c.state.paymentStatus = 'NOT CHARGED';
      this.log(c, cancelled ? 'warn' : 'error', (cancelled ? '■ ' : '✖ ') + e.message);
      if (t.id) try { repo.setTicketStatus(t.id, cancelled ? 'SAVED' : 'FAILED'); } catch { /* ignore */ }
      void fare;
    }
  }
}
