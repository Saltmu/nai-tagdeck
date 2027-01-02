import { unzipSync } from 'fflate';
import type { ImageResult } from '../generationProvider';
import { base64ToBytes } from './base64';
import { NovelAIError } from './errors';

/** 先頭のバイト列から画像の種類を判定する。 */
export function sniffImageType(bytes: Uint8Array): string | null {
  const at = (i: number) => bytes[i] ?? -1;
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return 'image/png';
  if (at(0) === 0xff && at(1) === 0xd8) return 'image/jpeg';
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function isZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

function toImage(bytes: Uint8Array, seed?: number): ImageResult | null {
  const type = sniffImageType(bytes);
  return type ? { blob: new Blob([bytes as BlobPart], { type }), seed } : null;
}

/** 応答は ZIP・JSON（base64）・画像そのもののどれでも受け付ける。 */
export function extractImages(buffer: ArrayBuffer): ImageResult[] {
  const bytes = new Uint8Array(buffer);
  let images: Array<ImageResult | null>;

  if (isZip(bytes)) {
    let files: Record<string, Uint8Array>;
    try {
      files = unzipSync(bytes);
    } catch {
      throw new NovelAIError(0, '応答の ZIP データを展開できませんでした');
    }
    images = Object.keys(files)
      .sort()
      .map((name) => toImage(files[name]!));
  } else if (sniffImageType(bytes)) {
    images = [toImage(bytes)];
  } else {
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new NovelAIError(0, '応答を読み取れませんでした');
    }
    const rawImages =
      parsed && typeof parsed === 'object' && Array.isArray((parsed as { images?: unknown }).images)
        ? (parsed as { images: unknown[] }).images
        : [];
    images = rawImages.map((img) => {
      if (!img || typeof img !== 'object') return null;
      const { image, seed } = img as { image?: unknown; seed?: unknown };
      return typeof image === 'string'
        ? toImage(base64ToBytes(image), typeof seed === 'number' ? seed : undefined)
        : null;
    });
  }

  const found = images.filter((i): i is ImageResult => i !== null);
  if (found.length === 0) throw new NovelAIError(0, '応答に画像が含まれていませんでした');
  return found;
}
