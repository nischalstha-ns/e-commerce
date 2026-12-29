import { NextRequest, NextResponse } from 'next/server';
import { rateLimit, clientIp, readCappedJson } from '@/lib/security/rateLimit';
export async function POST(request: NextRequest) {
  if (!rateLimit(`errors:${clientIp(request.headers)}`, 30)) return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  const body = await readCappedJson(request);
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invalid body' }, { status: 400 });
  console.error('Error Tracked:', { timestamp: new Date().toISOString(),
    message: String((body as any).message || '').slice(0, 500),
    path: String((body as any).path || '').slice(0, 200), ip: clientIp(request.headers) });
  return NextResponse.json({ success: true });
}
