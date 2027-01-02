import type { ImageResult } from '../generationProvider';
import { validateToken } from '../token';
import { base64ToBytes } from './base64';
import { NovelAIError, parseRetryAfter, readErrorMessage } from './errors';
import type { GenerateRequest } from './request';
import { extractImages, sniffImageType } from './response';
import { createRequestSignal, createTimeoutError, isTimeoutError } from './timeout';

export const GENERATE_URL = 'https://image.novelai.net/ai/generate-image';
export const REQUEST_TIMEOUT_MS = 120_000;

const CORRELATION_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** NovelAI の 500 問い合わせ用 `x-correlation-id`（英数字6文字）。 */
export function createCorrelationId(): string {
  const length = 6;
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CORRELATION_ALPHABET[bytes[i]! % CORRELATION_ALPHABET.length];
  }
  return out;
}

function attachMultipartReferenceImages(form: FormData, body: GenerateRequest): GenerateRequest {
  const rawRefs = body.parameters?.director_reference_images;
  if (!Array.isArray(rawRefs) || rawRefs.length === 0) return body;

  const partNames: string[] = [];
  for (let i = 0; i < rawRefs.length; i++) {
    const value = rawRefs[i];
    if (typeof value !== 'string' || !value.trim()) {
      throw new NovelAIError(0, '参照画像の送信データが不正です');
    }
    const bytes = base64ToBytes(value, '参照画像の送信データを読み取れませんでした');
    const mime = sniffImageType(bytes) ?? 'image/png';
    const partName = `director_ref_${i}`;
    form.append(partName, new Blob([bytes as BlobPart], { type: mime }), 'blob');
    partNames.push(partName);
  }

  return {
    ...body,
    parameters: {
      ...body.parameters,
      director_reference_images: partNames,
    },
  };
}

function attachMultipartInpaintImages(form: FormData, body: GenerateRequest): GenerateRequest {
  if (body.action !== 'infill') return body;
  const rawRefs = body.parameters?.director_reference_images;
  if (Array.isArray(rawRefs) && rawRefs.length > 0) {
    throw new NovelAIError(0, 'インペイントと精密参照は同時に使用できません');
  }
  const rawImage = body.parameters?.image;
  const rawMask = body.parameters?.mask;
  if (typeof rawImage !== 'string' || !rawImage.trim() || typeof rawMask !== 'string' || !rawMask.trim()) {
    throw new NovelAIError(0, 'インペイントの送信データが不正です');
  }

  const imageBytes = base64ToBytes(rawImage, 'インペイントのベース画像を読み取れませんでした');
  const maskBytes = base64ToBytes(rawMask, 'インペイントのマスク画像を読み取れませんでした');
  const imageMime = sniffImageType(imageBytes) ?? 'image/png';
  const maskMime = sniffImageType(maskBytes) ?? 'image/png';

  form.append('image', new Blob([imageBytes as BlobPart], { type: imageMime }), 'blob');
  form.append('mask', new Blob([maskBytes as BlobPart], { type: maskMime }), 'blob');

  return {
    ...body,
    parameters: {
      ...body.parameters,
      image: 'image',
      mask: 'mask',
    },
  };
}

/**
 * 公式 Web UI と同じく multipart/form-data の `request` パートに JSON を入れて送る。
 * 精密参照は `director_ref_N`、インペイントは `image` / `mask` パートとして添付し、JSON 側にはパート名を入れる。
 * トークンは Authorization ヘッダーにだけ載せ、URL には入れない。
 */
export async function requestImages(
  token: string,
  body: GenerateRequest,
  signal?: AbortSignal,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<ImageResult[]> {
  const tokenError = validateToken(token);
  if (tokenError) throw new NovelAIError(0, `トークンの形式が正しくありません（${tokenError}）`);

  const correlationId = createCorrelationId();
  const form = new FormData();
  const payload =
    body.action === 'infill'
      ? attachMultipartInpaintImages(form, body)
      : attachMultipartReferenceImages(form, body);
  form.append('request', new Blob([JSON.stringify(payload)], { type: 'application/json' }), 'blob');

  const { signal: requestSignal, cleanup } = createRequestSignal(signal, timeoutMs);
  try {
    const res = await fetch(GENERATE_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'x-correlation-id': correlationId,
      },
      body: form,
      signal: requestSignal,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok) {
      const message = await readErrorMessage(res, requestSignal);
      if (requestSignal?.aborted) throw requestSignal.reason ?? createTimeoutError();
      throw new NovelAIError(res.status, message, {
        retryAfterSeconds: parseRetryAfter(res.headers?.get('retry-after') ?? null),
        correlationId,
      });
    }
    const buffer = await res.arrayBuffer();
    if (requestSignal?.aborted) throw requestSignal.reason ?? createTimeoutError();
    return extractImages(buffer);
  } catch (err) {
    if (requestSignal?.aborted && !signal?.aborted && isTimeoutError(requestSignal.reason)) {
      throw requestSignal.reason;
    }
    throw err;
  } finally {
    cleanup();
  }
}
