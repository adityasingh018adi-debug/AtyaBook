// Payment gateway abstraction. Every payment needs an explicit approval from the
// user in the UI before `authorize` is called by the workflow.
import crypto from 'crypto';

export interface GatewayOrder { orderId: string; amount: number; currency: 'INR'; receipt: string }
export interface GatewayPayment { paymentId: string; status: 'AUTHORIZED' | 'CAPTURED' | 'FAILED' | 'CANCELLED'; message?: string }

export interface PaymentGateway {
  readonly name: string;
  readonly sandbox: boolean;
  createOrder(amount: number, receipt: string): Promise<GatewayOrder>;
  /** Collects payment for an order. Real gateways open their hosted checkout. */
  authorize(order: GatewayOrder, meta: { description: string; mobile: string; method: string }): Promise<GatewayPayment>;
  refund(paymentId: string, amount: number): Promise<{ refundId: string; status: 'PENDING' | 'REFUNDED' }>;
}

export class SandboxGateway implements PaymentGateway {
  readonly name = 'SANDBOX';
  readonly sandbox = true;
  constructor(private opts: { failNext?: boolean } = {}) {}
  async createOrder(amount: number, receipt: string): Promise<GatewayOrder> {
    if (!(amount > 0)) throw new Error('Invalid amount');
    return { orderId: 'order_SBX' + crypto.randomBytes(6).toString('hex'), amount, currency: 'INR', receipt };
  }
  async authorize(order: GatewayOrder): Promise<GatewayPayment> {
    await new Promise((r) => setTimeout(r, 200));
    if (this.opts.failNext) { this.opts.failNext = false; return { paymentId: '', status: 'FAILED', message: 'Simulated decline' }; }
    return { paymentId: 'pay_SBX' + crypto.randomBytes(6).toString('hex'), status: 'CAPTURED' };
    void order;
  }
  async refund(paymentId: string) { return { refundId: 'rfnd_SBX' + paymentId.slice(-6), status: 'REFUNDED' as const }; }
}

/** Opens Razorpay Standard Checkout and resolves with the handler response. Injected by main.ts (needs a BrowserWindow). */
export type CheckoutOpener = (opts: { keyId: string; order: GatewayOrder; description: string; mobile: string; method: string }) =>
  Promise<{ razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string } | null>;

export function verifyRazorpaySignature(orderId: string, paymentId: string, signature: string, secret: string): boolean {
  const expected = crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
  return expected.length === signature.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}

export class RazorpayGateway implements PaymentGateway {
  readonly name = 'RAZORPAY';
  readonly sandbox: boolean;
  constructor(private cfg: { keyId: string; keySecret: string; openCheckout: CheckoutOpener; fetchImpl?: typeof fetch }) {
    if (!cfg.keyId || !cfg.keySecret) throw new Error('Razorpay is not configured. Add Key ID and Key Secret in Settings → Application preferences.');
    this.sandbox = cfg.keyId.startsWith('rzp_test_');
  }
  private auth() { return 'Basic ' + Buffer.from(`${this.cfg.keyId}:${this.cfg.keySecret}`).toString('base64'); }
  private async api<T>(p: string, body: unknown): Promise<T> {
    const res = await (this.cfg.fetchImpl ?? fetch)('https://api.razorpay.com/v1' + p, {
      method: 'POST', headers: { Authorization: this.auth(), 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const j = await res.json() as any;
    if (!res.ok) throw new Error(`Razorpay: ${j?.error?.description ?? res.status}`);
    return j as T;
  }
  async createOrder(amount: number, receipt: string): Promise<GatewayOrder> {
    const o = await this.api<{ id: string }>('/orders', { amount: Math.round(amount * 100), currency: 'INR', receipt: receipt.slice(0, 40), payment_capture: 1 });
    return { orderId: o.id, amount, currency: 'INR', receipt };
  }
  async authorize(order: GatewayOrder, meta: { description: string; mobile: string; method: string }): Promise<GatewayPayment> {
    const r = await this.cfg.openCheckout({ keyId: this.cfg.keyId, order, ...meta });
    if (!r) return { paymentId: '', status: 'CANCELLED', message: 'Checkout closed by user' };
    if (r.razorpay_order_id !== order.orderId || !verifyRazorpaySignature(r.razorpay_order_id, r.razorpay_payment_id, r.razorpay_signature, this.cfg.keySecret))
      return { paymentId: r.razorpay_payment_id, status: 'FAILED', message: 'Payment signature verification failed' };
    return { paymentId: r.razorpay_payment_id, status: 'CAPTURED' };
  }
  async refund(paymentId: string, amount: number) {
    const r = await this.api<{ id: string; status: string }>(`/payments/${paymentId}/refund`, { amount: Math.round(amount * 100) });
    return { refundId: r.id, status: (r.status === 'processed' ? 'REFUNDED' : 'PENDING') as 'PENDING' | 'REFUNDED' };
  }
}
