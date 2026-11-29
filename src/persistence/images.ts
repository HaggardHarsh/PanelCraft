import { sha256Hex } from './hash';

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export const MAX_IMAGE_SIDE = 4096;
export const RASTER_MIMES = ['image/png', 'image/jpeg', 'image/webp'] as const;

export const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};

/** Identify the format from file content, not the file name. */
export function sniffMime(b: Uint8Array): string | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (
    b.length >= 12 &&
    String.fromCharCode(b[0], b[1], b[2], b[3]) === 'RIFF' &&
    String.fromCharCode(b[8], b[9], b[10], b[11]) === 'WEBP'
  )
    return 'image/webp';
  const head = new TextDecoder().decode(b.slice(0, 256)).trimStart();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'image/svg+xml';
  return null;
}

export async function decodeDimensions(blob: Blob): Promise<{ width: number; height: number }> {
  if (blob.type === 'image/svg+xml') {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return { width: img.naturalWidth, height: img.naturalHeight };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const bmp = await createImageBitmap(blob);
  const d = { width: bmp.width, height: bmp.height };
  bmp.close();
  return d;
}

export interface ValidatedImage {
  hash: string;
  mime: string;
  width: number;
  height: number;
  blob: Blob;
}

export async function validateUpload(file: File): Promise<ValidatedImage> {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(`“${file.name}” is larger than the 8 MiB limit.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = sniffMime(bytes);
  if (!mime || !(RASTER_MIMES as readonly string[]).includes(mime))
    throw new Error(`“${file.name}” is not a supported image. Use PNG, JPEG, or WebP.`);
  const blob = new Blob([bytes], { type: mime });
  let dims: { width: number; height: number };
  try {
    dims = await decodeDimensions(blob);
  } catch {
    throw new Error(`“${file.name}” could not be decoded as an image.`);
  }
  if (dims.width > MAX_IMAGE_SIDE || dims.height > MAX_IMAGE_SIDE)
    throw new Error(`“${file.name}” is ${dims.width}×${dims.height}; the limit is 4096 pixels per side.`);
  return { hash: await sha256Hex(bytes), mime, blob, ...dims };
}
