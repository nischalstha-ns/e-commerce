import { NextRequest, NextResponse } from 'next/server';
import { rateLimit, clientIp, readCappedJson } from '@/lib/security/rateLimit';
export async function POST(request: NextRequest) {
  if (!rateLimit(`analytics:${clientIp(request.headers)}`, 60)) return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  const body = await readCappedJson(request);
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invalid body' }, { status: 400 });
  console.log('Analytics Event:', { timestamp: new Date().toISOString(),
    event: String((body as any).event || 'unknown').slice(0, 80),
    path: String((body as any).path || '').slice(0, 200) });
  return NextResponse.json({ success: true });
}
