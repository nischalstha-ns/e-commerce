// Upload validation by magic bytes (Phase 2). Pure: no I/O, unit-testable.
// The client-declared MIME type / extension is never trusted — the file
// signature decides. SVG is rejected outright (script-bearing format).

export type ImageKind = 'jpeg' | 'png' | 'gif' | 'webp' | 'avif';

export const IMAGE_MIME: Record<ImageKind, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
};

const MIME_ALIASES: Record<string, ImageKind> = {
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/pjpeg': 'jpeg',
  'image/png': 'png',
  'image/x-png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
};

function ascii(bytes: Uint8Array, start: number, len: number): string {
  let s = '';
  for (let i = start; i < start + len && i < bytes.length; i++)
    s += String.fromCharCode(bytes[i]);
  return s;
}

/** Detect image type from magic bytes; null when not a supported image. */
export function detectImageType(bytes: Uint8Array): ImageKind | null {
  if (!bytes || bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return 'png';
  // GIF: GIF87a / GIF89a
  const gif = ascii(bytes, 0, 6);
  if (gif === 'GIF87a' || gif === 'GIF89a') return 'gif';
  // WebP: RIFF....WEBP
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'webp';
  // AVIF: ISO-BMFF ftyp box with avif/avis brand
  if (ascii(bytes, 4, 4) === 'ftyp') {
    const brand = ascii(bytes, 8, 4);
    if (brand === 'avif' || brand === 'avis' || brand === 'avio') return 'avif';
    // Compatible brands list follows the minor version (bytes 16+).
    for (let off = 16; off + 4 <= Math.min(bytes.length, 64); off += 4) {
      const b = ascii(bytes, off, 4);
      if (b === 'avif' || b === 'avis') return 'avif';
    }
  }
  return null;
}

export interface ImageDimensions { width: number; height: number }

/** Header-only dimension parsing (no decode). Null when unknown (e.g. AVIF). */
export function imageDimensions(bytes: Uint8Array, kind: ImageKind): ImageDimensions | null {
  try {
    if (kind === 'png' && bytes.length >= 24) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      return { width: view.getUint32(16), height: view.getUint32(20) }; // IHDR
    }
    if (kind === 'gif' && bytes.length >= 10) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
    }
    if (kind === 'jpeg') {
      // Scan segments for a Start-Of-Frame marker (C0-CF except C4/C8/CC).
      let off = 2;
      while (off + 9 < bytes.length) {
        if (bytes[off] !== 0xff) { off += 1; continue; }
        const marker = bytes[off + 1];
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          off += 2; continue;
        }
        const len = (bytes[off + 2] << 8) + bytes[off + 3];
        if (len < 2) return null;
        const isSof = marker >= 0xc0 && marker <= 0xcf &&
          marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
        if (isSof) {
          const height = (bytes[off + 5] << 8) + bytes[off + 6];
          const width = (bytes[off + 7] << 8) + bytes[off + 8];
          return { width, height };
        }
        off += 2 + len;
      }
      return null;
    }
    if (kind === 'webp' && bytes.length >= 30) {
      const chunk = ascii(bytes, 12, 4);
      if (chunk === 'VP8X') {
        const w = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
        const h = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
        return { width: w, height: h };
      }
      if (chunk === 'VP8L' && bytes[20] === 0x2f) {
        const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24);
        return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
      }
      if (chunk === 'VP8 ') {
        const w = (bytes[26] | (bytes[27] << 8)) & 0x3fff;
        const h = (bytes[28] | (bytes[29] << 8)) & 0x3fff;
        return { width: w, height: h };
      }
      return null;
    }
    return null; // avif: dimensions need full box parsing; size cap still applies
  } catch {
    return null;
  }
}

/** Safe base name: strips paths/extensions, keeps [a-z0-9-_], caps length. */
export function sanitizeFileName(name: unknown, fallback = 'image'): string {
  const base = String(name || '')
    .replace(/\\/g, '/')
    .split('/')
    .pop() || '';
  const stem = base.replace(/\.[a-zA-Z0-9]{1,10}$/, '');
  const clean = stem
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '')
    .slice(0, 80)
    .replace(/[-_.]+$/g, '');
  return clean || fallback;
}

export interface UploadValidationOptions {
  maxBytes?: number;
  maxDimension?: number; // max width AND height in px
  maxPixels?: number; // decompression-bomb guard
}

export interface UploadValidationResult {
  ok: boolean;
  errors: string[];
  kind: ImageKind | null;
  mime: string | null;
  width: number | null;
  height: number | null;
  safeName: string; // sanitised stem + correct extension for detected kind
  size: number;
}

export function validateImageUpload(input: {
  bytes: Uint8Array;
  declaredType?: string | null;
  fileName?: string | null;
} & UploadValidationOptions): UploadValidationResult {
  const maxBytes = input.maxBytes ?? 8 * 1024 * 1024;
  const maxDimension = input.maxDimension ?? 8000;
  const maxPixels = input.maxPixels ?? 40_000_000;
  const errors: string[] = [];
  const size = input.bytes?.length ?? 0;

  if (!size) errors.push('File is empty');
  if (size > maxBytes) errors.push(`File too large (max ${Math.floor(maxBytes / 1024 / 1024)} MB)`);

  const kind = size ? detectImageType(input.bytes) : null;
  if (size && !kind) {
    errors.push('Only image files (jpeg, png, webp, gif, avif) are allowed');
  }

  if (kind && input.declaredType) {
    const declared = MIME_ALIASES[String(input.declaredType).toLowerCase().trim()];
    // Declared type that disagrees with the signature = spoofing attempt.
    // An absent/unknown declared type is tolerated; the signature rules.
    if (declared && declared !== kind)
      errors.push('File content does not match its declared type');
  }

  const dims = kind ? imageDimensions(input.bytes, kind) : null;
  if (dims) {
    if (!dims.width || !dims.height) errors.push('Invalid image dimensions');
    else if (dims.width > maxDimension || dims.height > maxDimension)
      errors.push(`Image dimensions too large (max ${maxDimension}px per side)`);
    else if (dims.width * dims.height > maxPixels)
      errors.push('Image pixel count too large');
  }

  const ext = kind === 'jpeg' ? 'jpg' : kind || 'bin';
  return {
    ok: errors.length === 0,
    errors,
    kind,
    mime: kind ? IMAGE_MIME[kind] : null,
    width: dims?.width ?? null,
    height: dims?.height ?? null,
    safeName: `${sanitizeFileName(input.fileName)}.${ext}`,
    size,
  };
}
