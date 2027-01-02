import { createTimeoutError, isTimeoutError } from './timeout';

export interface NovelAIErrorOptions {
  retryAfterSeconds?: number;
  correlationId?: string;
}

export class NovelAIError extends Error {
  readonly retryAfterSeconds?: number;
  readonly correlationId?: string;

  constructor(
    readonly status: number,
    message: string,
    options?: NovelAIErrorOptions,
  ) {
    super(message);
    this.name = 'NovelAIError';
    this.retryAfterSeconds = options?.retryAfterSeconds;
    this.correlationId = options?.correlationId;
  }
}

export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const timestamp = Date.parse(trimmed);
  if (!Number.isFinite(timestamp)) return undefined;
  return Math.max(0, Math.ceil((timestamp - now) / 1000));
}

const BASE64_PREVIEW_LENGTH = 64;
const MAX_ERROR_DETAIL_LENGTH = 300;
const DATA_URL_BASE64_RE = /data:[^;\s,"']+?;base64,[A-Za-z0-9+/=_-]+/gi;
const LONG_BASE64_RE = /(?<![A-Za-z0-9_-])[A-Za-z0-9+/]{65,}[A-Za-z0-9+/=]*/g;

/**
 * エラー文に含まれる長い base64 / data URL 文字列を先頭 64 文字で打ち切り、全体長も上限に収める。
 */
export function sanitizeErrorMessage(raw: string, maxLength = MAX_ERROR_DETAIL_LENGTH): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const truncateMatch = (match: string) =>
    match.length > BASE64_PREVIEW_LENGTH ? `${match.slice(0, BASE64_PREVIEW_LENGTH)}…` : match;
  const redacted = trimmed
    .replace(DATA_URL_BASE64_RE, truncateMatch)
    .replace(LONG_BASE64_RE, truncateMatch);
  return redacted.length > maxLength ? `${redacted.slice(0, maxLength)}…` : redacted;
}

function extractArrayMessages(items: unknown[]): string[] {
  return items
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (item && typeof item === 'object') {
        const record = item as { msg?: unknown; message?: unknown };
        const msg = typeof record.msg === 'string' ? record.msg : typeof record.message === 'string' ? record.message : '';
        return msg.trim();
      }
      return '';
    })
    .filter((msg) => msg.length > 0);
}

function extractErrorField(data: Record<string, unknown>): string | null {
  for (const key of ['message', 'error', 'detail'] as const) {
    const value = data[key];
    if (typeof value === 'string' && value.trim()) return sanitizeErrorMessage(value);
    if (Array.isArray(value)) {
      const messages = extractArrayMessages(value);
      if (messages.length > 0) return sanitizeErrorMessage(messages.join(', '));
    }
  }
  const nestedError = data.error;
  if (nestedError && typeof nestedError === 'object') {
    const message = (nestedError as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return sanitizeErrorMessage(message);
  }
  return null;
}

export async function readErrorMessage(res: Response, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) throw signal.reason ?? createTimeoutError();
  let text: string;
  try {
    text = await res.text();
  } catch (err) {
    if (signal?.aborted) throw signal.reason ?? err;
    if (isTimeoutError(err)) throw err;
    return '';
  }
  try {
    const data: unknown = JSON.parse(text);
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const extracted = extractErrorField(data as Record<string, unknown>);
      if (extracted) return extracted;
    }
  } catch {
    // JSON でなければ本文を使う
  }
  const trimmed = text.trim();
  const contentType = res.headers?.get('content-type') ?? '';
  if (contentType.includes('text/html') || trimmed.startsWith('<')) return '';
  return sanitizeErrorMessage(trimmed);
}

/** 画面に出すエラー文。 */
export function describeError(error: unknown): string {
  if (isTimeoutError(error)) {
    return '生成がタイムアウトしました。時間をおいてもう一度お試しください';
  }
  if (error instanceof NovelAIError) {
    const cleanMessage = sanitizeErrorMessage(error.message);
    const detail = cleanMessage ? `（${cleanMessage}）` : '';
    const corr = error.correlationId ? ` [ID: ${error.correlationId}]` : '';
    switch (error.status) {
      case 0:
        return cleanMessage;
      case 400:
        return `リクエストの内容が受け付けられませんでした${detail}`;
      case 401:
        return 'トークンが無効です。設定でトークンを確認してください';
      case 402:
        return `Anlas が足りないか、プランの範囲外です${detail}`;
      case 403:
        return `アクセスが拒否されました。アカウントやプランの状態、トークンの権限を確認してください${detail}`;
      case 429:
        return error.retryAfterSeconds && error.retryAfterSeconds > 0
          ? `リクエストが多すぎるか、同時に生成できる数の上限です。${error.retryAfterSeconds}秒ほど待ってから、もう一度お試しください`
          : '同時に生成できる数の上限です。前の生成が終わってから、もう一度押してください';
      case 502:
      case 503:
      case 504:
        return `NovelAI のサーバーが一時的に応答できません（${error.status}）。時間をおいてもう一度お試しください${detail}${corr}`;
      default:
        return error.status >= 500
          ? `NovelAI 側でエラーが起きました（${error.status}）${detail}${corr}`
          : `生成できませんでした（${error.status}）${detail}`;
    }
  }
  if (error instanceof TypeError) return 'NovelAI に接続できませんでした。通信状態を確認してください';
  if (error instanceof SyntaxError) return '応答を読み取れませんでした';
  return `生成できませんでした: ${sanitizeErrorMessage(String(error))}`;
}
