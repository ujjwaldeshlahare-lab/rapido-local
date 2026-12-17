// Payment gateway adapter. PAYMENTS_MODE=mock for local/staging demos, =razorpay for real (test or live keys).
import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import { config } from './config.js';


async function razorpay(path, body) {
  const rz = config.payments;
  const res = await fetch('https://api.razorpay.com/v1/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: 'Basic ' + Buffer.from(rz.razorpayKeyId + ':' + rz.razorpayKeySecret).toString('base64'),
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error('Payment gateway error ' + res.status);
  return res.json();
}

export const paymentsMode = () => config.payments.mode;

/** Create a gateway order for amountPaise. Returns {gatewayOrderId}. */
export async function createGatewayOrder(amountPaise, receipt, notes) {
  const rz = config.payments;
  if (rz.mode === 'mock') return { gatewayOrderId: 'order_mock_' + crypto.randomBytes(8).toString('hex') };
  if (rz.mode !== 'razorpay') throw new Error('Payments disabled');
  const order = await razorpay('orders', { amount: amountPaise, currency: 'INR', receipt: receipt.slice(0, 40), notes });
  if (order.amount !== amountPaise || order.currency !== 'INR' || !order.id) throw new Error('Gateway returned a different amount');
  return { gatewayOrderId: order.id };
}

/**
 * Confirm a payment. Returns {paymentId, paidAt} or throws.
 * Razorpay: checks the checkout signature, then asks Razorpay that the order is paid
 * with a captured payment of exactly the expected amount.
 */
export async function confirmPayment(order, input) {
  const rz = config.payments;
  if (order.gateway === 'mock') {
    if (rz.mode !== 'mock' || input?.mock !== true) throw new Error('Mock payments are disabled');
    return { paymentId: 'pay_mock_' + crypto.randomBytes(6).toString('hex'), paidAt: new Date().toISOString() };
  }
  const { razorpay_order_id: oid, razorpay_payment_id: pid, razorpay_signature: sig } = input || {};
  if (oid !== order.gateway_order_id || !/^pay_[A-Za-z0-9]+$/.test(pid || '') || !/^[a-f0-9]{64}$/.test(sig || '')) throw new Error('Invalid payment details');
  const expected = crypto.createHmac('sha256', rz.razorpayKeySecret).update(oid + '|' + pid).digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) throw new Error('Invalid payment signature');
  const gwOrder = await razorpay('orders/' + encodeURIComponent(oid));
  const payments = await razorpay('orders/' + encodeURIComponent(oid) + '/payments');
  const paid = payments.items?.find(p => p.id === pid && p.status === 'captured' && p.amount === order.amount_paise && p.currency === 'INR' && !p.amount_refunded);
  if (gwOrder.status !== 'paid' || gwOrder.amount !== order.amount_paise || !paid) throw new Error('Payment not confirmed yet');
  return { paymentId: paid.id, paidAt: new Date(paid.created_at * 1000).toISOString() };
}
