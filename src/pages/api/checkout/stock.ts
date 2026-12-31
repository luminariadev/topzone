// src/pages/api/checkout/stock.ts
// Server-side stock validation
export const prerender = false;
import type { APIRoute } from 'astro';

const SIMULATED_MAX_STOCK = 999;

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export const POST: APIRoute = async ({ request }) => {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return jsonResponse({ error: 'Invalid JSON request body' }, 400);
    }

    const { items } = body as { items?: unknown };
    if (!Array.isArray(items) || items.length === 0) {
      return jsonResponse({ error: 'Invalid items: non-empty array required' }, 400);
    }

    const results = [];
    for (const raw of items) {
      if (!raw || typeof raw !== 'object') {
        return jsonResponse({ error: 'Invalid item entry' }, 400);
      }
      const item = raw as { id?: unknown; name?: unknown; qty?: unknown };
      const requested = typeof item.qty === 'number' && Number.isInteger(item.qty) && item.qty > 0 ? item.qty : null;
      if (requested === null) {
        return jsonResponse({ error: 'Invalid item qty: positive integer required' }, 400);
      }

      // In production: query Supabase for real stock
      // For now, simulate stock validation against a finite ceiling
      results.push({
        id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : 'unknown',
        name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : 'unknown',
        requested,
        available: requested <= SIMULATED_MAX_STOCK,
        stock: SIMULATED_MAX_STOCK,
      });
    }

    const allAvailable = results.every((r) => r.available);
    return jsonResponse({ success: true, allAvailable, results }, 200);
  } catch (err) {
    console.error('Stock validation error:', err);
    return jsonResponse({ error: 'Internal server error' }, 500);
  }
};
