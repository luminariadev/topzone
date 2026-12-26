// src/pages/api/webhook/midtrans.ts
// Midtrans payment webhook handler
export const prerender = false;
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { APIRoute } from 'astro';
import { supabase } from '../../../lib/supabase';

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function verifySignature(request: Request, payload: unknown): boolean {
  if (!import.meta.env.PROD) return true;
  const signatureHeader = request.headers.get('x-midtrans-signature');
  if (!signatureHeader) return false;
  const secret = import.meta.env.MIDTRANS_SERVER_KEY ?? '';
  if (!secret) return false;
  const expected = createHmac('sha512', secret).update(JSON.stringify(payload)).digest('hex');
  return safeEqualHex(signatureHeader, expected);
}

async function isAlreadyProcessed(transactionId: string): Promise<boolean> {
  if (!supabase) return false;
  const { data } = await supabase.from('transactions').select('id').eq('midtrans_transaction_id', transactionId).single();
  return !!data;
}

export const POST: APIRoute = async ({ request }) => {
  try {
    const notification = await request.json();
    const { order_id, transaction_status, fraud_status, payment_type, gross_amount, transaction_id } = notification ?? {};

    if (!verifySignature(request, notification)) {
      return new Response(JSON.stringify({ error: 'Invalid signature' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    }

    if (!order_id || !transaction_status) {
      return new Response(JSON.stringify({ error: 'Missing required fields: order_id and transaction_status' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    }

    if (transaction_id && await isAlreadyProcessed(transaction_id)) {
      return new Response(JSON.stringify({ success: true, status: 'already_processed' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    let newStatus = 'pending';
    switch (transaction_status) {
      case 'capture':
      case 'settlement': newStatus = fraud_status === 'challenge' ? 'pending' : 'completed'; break;
      case 'pending': newStatus = 'pending'; break;
      case 'deny':
      case 'cancel':
      case 'expire': newStatus = 'cancelled'; break;
      default: newStatus = 'pending';
    }

    if (supabase) {
      await supabase.from('orders').update({ status: newStatus, updated_at: new Date().toISOString() }).eq('id', order_id);
      await supabase.from('transactions').insert({ order_id, midtrans_transaction_id: transaction_id, payment_type, gross_amount, status: transaction_status, fraud_status, raw_response: JSON.stringify(notification), created_at: new Date().toISOString() });
    }

    return new Response(JSON.stringify({ success: true, status: newStatus }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  } catch (err) {
    console.error('Webhook error:', err);
    return new Response(JSON.stringify({ error: 'Webhook processing failed' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
};

export const GET: APIRoute = async () => {
  return new Response(JSON.stringify({ message: 'Midtrans webhook endpoint ready' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
