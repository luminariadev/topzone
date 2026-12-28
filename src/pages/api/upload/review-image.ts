import type { APIRoute } from 'astro';
import { randomUUID } from 'node:crypto';
import { supabase } from '../../../lib/supabase';

const MAX_FILE_SIZE = 2 * 1024 * 1024; // 2MB
const ALLOWED_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function hasValidMagicBytes(buf: Uint8Array, mimeType: string): boolean {
  if (mimeType === 'image/jpeg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buf.length >= 12 &&
      buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
      buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
    );
  }
  return false;
}

export const POST: APIRoute = async ({ request }) => {
  if (!supabase) {
    return jsonResponse({ error: 'Storage service unavailable' }, 503);
  }

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return jsonResponse({ error: 'Not authenticated' }, 401);
  }

  const formData = await request.formData();
  const file = formData.get('file');
  if (!(file instanceof File)) return jsonResponse({ error: 'No file' }, 400);
  if (file.size === 0 || file.size > MAX_FILE_SIZE) return jsonResponse({ error: 'Max 2MB' }, 400);

  const ext = ALLOWED_TYPES[file.type];
  if (!ext) return jsonResponse({ error: 'JPEG/PNG/WebP only' }, 400);

  const buf = new Uint8Array(await file.arrayBuffer());
  if (!hasValidMagicBytes(buf, file.type)) {
    return jsonResponse({ error: 'Invalid image file signature' }, 400);
  }

  const owner = (user.email || user.id).replace(/[^a-zA-Z0-9]/g, '_');
  const filePath = `review-images/${owner}-${randomUUID()}.${ext}`;
  const { error: upErr } = await supabase.storage.from('product-images').upload(filePath, buf, {
    contentType: file.type,
    upsert: false,
  });
  if (upErr) return jsonResponse({ error: upErr.message }, 500);

  const { data: { publicUrl } } = supabase.storage.from('product-images').getPublicUrl(filePath);
  return jsonResponse({ url: publicUrl }, 200);
};
