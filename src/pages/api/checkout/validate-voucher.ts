// src/pages/api/checkout/validate-voucher.ts
// Server-side voucher validation endpoint with Supabase + fallback (Fase 3.4 item 3)
export const prerender = false;
import type { APIRoute } from 'astro';
import { supabase } from '../../../lib/supabase';
import { z } from 'zod';

const voucherSchema = z.object({
  code: z.string().min(1).max(50),
  subtotal: z.number().min(0),
  userId: z.string().optional(),
});

const BUILTIN_VOUCHERS: Record<string, { type: 'percentage' | 'fixed'; discount: number; minPurchase: number; maxDiscount: number | null }> = {
  WELCOME10: { type: 'percentage', discount: 10, minPurchase: 50000, maxDiscount: 25000 },
  TOPZONE20: { type: 'percentage', discount: 20, minPurchase: 100000, maxDiscount: 50000 },
  HEMAT50K: { type: 'fixed', discount: 50000, minPurchase: 200000, maxDiscount: null },
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function calculateDiscount(
  subtotal: number,
  type: string,
  discount: number,
  maxDiscount: number | null | undefined,
): number {
  let amount = 0;
  if (type === 'percentage') {
    amount = Math.round((subtotal * discount) / 100);
    if (maxDiscount && amount > maxDiscount) amount = maxDiscount;
  } else {
    amount = discount;
  }
  return Math.max(0, Math.min(subtotal, amount));
}

export const POST: APIRoute = async ({ request }) => {
  const body = await request.json().catch(() => null);
  const parsed = voucherSchema.safeParse(body);

  if (!parsed.success) {
    return jsonResponse({ valid: false, error: 'Data tidak valid' }, 400);
  }

  const { code, subtotal } = parsed.data;
  const voucherCode = code.trim().toUpperCase();

  // 1. Try Supabase database vouchers first
  if (supabase) {
    const { data: dbVoucher, error: dbError } = await supabase
      .from('vouchers')
      .select('*')
      .eq('code', voucherCode)
      .eq('is_active', true)
      .single();

    if (!dbError && dbVoucher) {
      if (dbVoucher.max_uses && dbVoucher.used_count >= dbVoucher.max_uses) {
        return jsonResponse({ valid: false, error: 'Batas penggunaan voucher tercapai' }, 400);
      }
      if (dbVoucher.expires_at && new Date(dbVoucher.expires_at) < new Date()) {
        return jsonResponse({ valid: false, error: 'Voucher sudah kedaluwarsa' }, 400);
      }
      if (subtotal < (dbVoucher.min_purchase || 0)) {
        return jsonResponse({ valid: false, error: 'Min. belanja Rp ' + (dbVoucher.min_purchase || 0).toLocaleString('id-ID') }, 400);
      }
      const discountAmount = calculateDiscount(subtotal, dbVoucher.type, dbVoucher.discount, dbVoucher.max_discount);
      return jsonResponse({
        valid: true, code: voucherCode, type: dbVoucher.type,
        discountPercent: dbVoucher.type === 'percentage' ? dbVoucher.discount : null,
        discountAmount, finalTotal: subtotal - discountAmount,
      }, 200);
    }
  }

  // 2. Fallback to hardcoded vouchers (own-property lookup avoids prototype keys)
  const voucher = Object.prototype.hasOwnProperty.call(BUILTIN_VOUCHERS, voucherCode)
    ? BUILTIN_VOUCHERS[voucherCode]
    : undefined;
  if (!voucher) {
    return jsonResponse({ valid: false, error: 'Voucher tidak ditemukan' }, 404);
  }
  if (subtotal < voucher.minPurchase) {
    return jsonResponse({ valid: false, error: 'Min. belanja Rp ' + voucher.minPurchase.toLocaleString('id-ID') }, 400);
  }
  const discount = calculateDiscount(subtotal, voucher.type, voucher.discount, voucher.maxDiscount);
  return jsonResponse({
    valid: true, code: voucherCode, type: voucher.type,
    discountPercent: voucher.type === 'percentage' ? voucher.discount : null,
    discountAmount: discount, finalTotal: subtotal - discount,
  }, 200);
};
