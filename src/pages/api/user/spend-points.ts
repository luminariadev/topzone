// src/pages/api/user/spend-points.ts
// Points spending API endpoint for deducting points used in checkout
export const prerender = false;
import type { APIRoute } from 'astro';

export const POST: APIRoute = async ({ request }) => {
  const corsHeaders = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  };

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return new Response(JSON.stringify({ error: 'Invalid JSON request body' }), {
        status: 400, headers: corsHeaders,
      });
    }

    const { points, order_id } = body as { points?: unknown; order_id?: unknown };
    const isValidPoints = typeof points === 'number' && Number.isInteger(points) && points > 0;
    const isValidOrderId = typeof order_id === 'string' && order_id.trim().length > 0;

    if (!isValidPoints || !isValidOrderId) {
      return new Response(JSON.stringify({ error: 'Invalid request: positive integer points and order_id required' }), {
        status: 400, headers: corsHeaders,
      });
    }

    const safeOrderId = order_id.trim();

    const authHeader = request.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Not authenticated' }), { status: 401, headers: corsHeaders });
    }

    const { supabase } = await import('../../../lib/supabase');
    if (!supabase) {
      return new Response(JSON.stringify({ error: 'Database service unavailable' }), { status: 503, headers: corsHeaders });
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      return new Response(JSON.stringify({ error: 'Not authenticated' }), { status: 401, headers: corsHeaders });
    }

    const { data: { user }, error: authError } = await supabase.auth.getUser(token);

    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Authentication failed' }), { status: 401, headers: corsHeaders });
    }

    const userId = user.id;

    // Check current balance
    const { data: pointsData } = await supabase
      .from('user_points')
      .select('points_balance')
      .eq('user_id', userId)
      .single();

    if (!pointsData || pointsData.points_balance < points) {
      return new Response(JSON.stringify({ error: 'Insufficient points' }), { status: 400, headers: corsHeaders });
    }

    // Optimistic concurrency guard to prevent double-spending on concurrent requests
    const newBalance = pointsData.points_balance - points;
    const { data: updatedRows, error: updateError } = await supabase
      .from('user_points')
      .update({
        points_balance: newBalance,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId)
      .eq('points_balance', pointsData.points_balance)
      .gte('points_balance', points)
      .select('points_balance');

    if (updateError) throw updateError;
    if (!updatedRows || updatedRows.length === 0) {
      return new Response(JSON.stringify({ error: 'Balance changed concurrently, please retry' }), {
        status: 409, headers: corsHeaders,
      });
    }

    // Log history
    await supabase.from('points_history').insert({
      user_id: userId,
      points: -points,
      reason: 'spend',
      reference_type: 'order',
      reference_id: safeOrderId,
      description: `Used ${points.toLocaleString('id-ID')} points in order #${safeOrderId}`,
    });

    return new Response(JSON.stringify({
      success: true,
      message: `${points.toLocaleString('id-ID')} points deducted`,
      remaining: updatedRows[0].points_balance,
    }), { status: 200, headers: corsHeaders });
  } catch (err) {
    console.error('[spend-points] Error:', err);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500, headers: corsHeaders,
    });
  }
};

export const OPTIONS: APIRoute = () => {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
};