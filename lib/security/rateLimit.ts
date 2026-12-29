const buckets = new Map<string, { count: number; resetAt: number }>();
export function rateLimit(key: string, limit = 60, windowMs = 60000, now = Date.now()) {
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) { buckets.set(key, { count: 1, resetAt: now + windowMs }); return true; }
  if (b.count >= limit) return false;
  b.count += 1; return true;
}
export function clientIp(headers: Headers) {
  return headers.get('x-forwarded-for')?.split(',')[0]?.trim() || headers.get('x-real-ip') || 'unknown';
}
export async function readCappedJson(request: Request, maxBytes = 8192) {
  const text = await request.text();
  if (text.length > maxBytes) return null;
  try { return JSON.parse(text || '{}'); } catch { return null; }
}
