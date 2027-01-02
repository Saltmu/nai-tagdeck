import { NovelAIError } from './errors';

export function base64ToBytes(b64: string, errorMessage = '応答の画像データを読み取れませんでした'): Uint8Array {
  let bin: string;
  try {
    bin = atob(b64.replace(/^data:[^,]*,/, ''));
  } catch {
    throw new NovelAIError(0, errorMessage);
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
