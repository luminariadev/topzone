// src/pages/api/checkout/retry.ts
// Retry failed payment
export const prerender = false;
import type { APIRoute } from 'astro';

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export const POST: APIRoute = async ({ request }) => {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return jsonResponse({ error: 'Invalid JSON request body' }, 400);
  }

  const { orderId, total, customer } = body as {
    orderId?: unknown;
    total?: unknown;
    customer?: { name?: string; phone?: string; email?: string };
  };

  const validOrderId = typeof orderId === 'string' && orderId.trim().length > 0;
  const validTotal = typeof total === 'number' && Number.isFinite(total) && total > 0;
  const validCustomer = !!customer && typeof customer === 'object';

  if (!validOrderId || !validTotal || !validCustomer) {
    return jsonResponse({ error: 'Missing or invalid fields: orderId, total, and customer required' }, 400);
  }

  const serverKey = import.meta.env.MIDTRANS_SERVER_KEY;
  if (!serverKey) {
    return jsonResponse({ error: 'Payment gateway not configured' }, 503);
  }

  const isProduction = import.meta.env.MIDTRANS_PRODUCTION === 'true';
  const baseUrl = isProduction ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com';
  const authHeader = 'Basic ' + Buffer.from(`${serverKey}:`).toString('base64');

  try {
    const response = await fetch(`${baseUrl}/v1/payment-links`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': authHeader,
      },
      body: JSON.stringify({
        transaction_details: {
          order_id: orderId.trim(),
          gross_amount: Math.round(total),
        },
        customer: {
          first_name: customer.name,
          phone: customer.phone,
          email: customer.email,
        },
        payment_link: { custom_expiry: { duration: 1, unit: 'hours' } },
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error('[checkout/retry] Midtrans error:', response.status, data);
      return jsonResponse({ error: 'Payment gateway rejected retry request' }, 502);
    }

    return jsonResponse({
      success: true,
      token: data.token,
      redirect_url: data.payment_url,
    }, 200);
  } catch (err) {
    console.error('[checkout/retry] Unexpected error:', err);
    return jsonResponse({ error: 'Internal server error' }, 500);
  }
};
