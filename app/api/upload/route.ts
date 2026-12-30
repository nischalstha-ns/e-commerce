import { NextRequest, NextResponse } from 'next/server';
import { v2 as cloudinary } from 'cloudinary';
import { requireAuth, requirePermission } from '@/lib/security/serverGuard';
import { validateImageUpload } from '@/lib/security/uploadValidation';
import { clientIp, rateLimitAsync } from '@/lib/security/rateLimit';

try {
  cloudinary.config({
    cloud_name: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
} catch (error) {
  if (process.env.NODE_ENV === 'development') {
    console.error('Cloudinary config failed:', error);
  }
}

const MAX_BYTES = 8 * 1024 * 1024; // 8 MB

export async function POST(request: NextRequest) {
  try {
    // Uploads cost money / quota — signed-in staff with media:create only
    // (super/shop admin, manager, inventory staff; legacy admin/shop map in).
    // Token is verified with checkRevoked via the server guard.
    // Peek at purpose without consuming the body twice: clone for formData.
    const peek = await request.clone().formData().catch(() => null);
    const purpose = String(peek?.get('purpose') || '');
    let actorUid: string;
    if (purpose === 'profile') {
      // Own profile photo: any signed-in user, folder forced below.
      const guard = await requireAuth(request);
      if (guard.response) return guard.response;
      actorUid = guard.actor.uid;
    } else {
      const guard = await requirePermission(request, 'media:create');
      if (guard.response) return guard.response;
      actorUid = guard.actor.uid;
    }

    if (!(await rateLimitAsync(`upload:${actorUid}:${clientIp(request.headers)}`, purpose === 'profile' ? 10 : 30)))
      return NextResponse.json({ error: 'Too many uploads. Please wait a minute.' }, { status: 429 });

    if (!process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      return NextResponse.json({ error: 'Cloudinary not configured' }, { status: 500 });
    }

    const declared = Number(request.headers.get('content-length') || 0);
    if (declared > MAX_BYTES + 1024 * 1024)
      return NextResponse.json({ error: 'File too large (max 8 MB)' }, { status: 413 });
    const formData = peek || await request.formData();
    const file = formData.get('file') as File | null;
    const folder = purpose === 'profile' ? 'profiles'
      : (formData.get('folder') as string) || 'uploads';

    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'File too large (max 8 MB)' }, { status: 413 });
    }
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(folder)) {
      return NextResponse.json({ error: 'Invalid folder' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    // Magic-byte validation: declared MIME/extension are not trusted.
    // Rejects spoofed types, SVG/scripts, oversize dimensions/pixels.
    const validation = validateImageUpload({
      bytes: buffer,
      declaredType: file.type,
      fileName: file.name,
      maxBytes: MAX_BYTES,
    });
    if (!validation.ok) {
      return NextResponse.json({ error: validation.errors[0] }, { status: 400 });
    }

    const publicId = `${validation.safeName.replace(/\.[a-z0-9]+$/, '')}-${Date.now()}`;
    const result = await new Promise((resolve, reject) => {
      cloudinary.uploader.upload_stream(
        {
          folder,
          public_id: publicId,
          resource_type: 'image',
          transformation: [
            { width: 800, height: 800, crop: 'fill' },
            { quality: 'auto', fetch_format: 'auto' },
          ],
        },
        (error, result) => {
          if (error) reject(error);
          else resolve(result);
        },
      ).end(buffer);
    });

    return NextResponse.json({
      url: (result as any).secure_url,
      format: validation.kind,
      width: validation.width,
      height: validation.height,
    });
  } catch (error) {
    console.error('Upload failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Upload failed' }, { status: 500 });
  }
}
