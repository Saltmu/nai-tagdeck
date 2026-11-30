import type { GraphModel, Tensor } from '@tensorflow/tfjs';

export type AndroidNsfwClassName = 'nonnude' | 'nude';

export const ANDROID_NSFW_CLASSES: readonly AndroidNsfwClassName[] = ['nonnude', 'nude'];

export interface AndroidNsfwCheckResult {
  detectorId: 'nsfw-detector-android';
  detectorLabel: string;
  predictions: Record<AndroidNsfwClassName, number>;
}

const INPUT_SIZE = 224;
const INPUT_ZERO_POINT = 128;
const INPUT_SCALE = 127;
const MODEL_RELATIVE_PATH = './models/nsfw-detector-android/model.json';
const MAX_RESULT_CACHE = 100;

const resultCache = new Map<string, AndroidNsfwCheckResult>();
let activeModel: GraphModel | null = null;
let loadingPromise: Promise<GraphModel> | null = null;
let classifyQueue: Promise<unknown> = Promise.resolve();
let tfInitialized = false;

export type AndroidNsfwClassifierFn = (blob: Blob) => Promise<AndroidNsfwCheckResult>;
let customClassifier: AndroidNsfwClassifierFn | null = null;

export function getCachedAndroidNsfwResult(imageId: string): AndroidNsfwCheckResult | null {
  return resultCache.get(imageId) ?? null;
}

function setCachedAndroidNsfwResult(imageId: string, result: AndroidNsfwCheckResult): void {
  if (resultCache.has(imageId)) resultCache.delete(imageId);
  resultCache.set(imageId, result);
  while (resultCache.size > MAX_RESULT_CACHE) {
    const oldest = resultCache.keys().next().value;
    if (oldest === undefined) break;
    resultCache.delete(oldest);
  }
}

export function normalizeAndroidPredictions(raw: ArrayLike<number>): Record<AndroidNsfwClassName, number> {
  const clamp = (value: number | undefined): number =>
    typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  return {
    nonnude: clamp(raw[0]),
    nude: clamp(raw[1]),
  };
}

function resolveModelUrl(): string {
  if (typeof document !== 'undefined' && document.baseURI) {
    return new URL(MODEL_RELATIVE_PATH, document.baseURI).href;
  }
  return MODEL_RELATIVE_PATH;
}

async function loadAndroidModel(): Promise<GraphModel> {
  if (activeModel) return activeModel;
  if (loadingPromise) return loadingPromise;

  const promise = (async () => {
    const tf = await import('@tensorflow/tfjs');
    if (!tfInitialized) {
      tf.enableProdMode();
      await tf.ready();
      tfInitialized = true;
    }
    const model = await tf.loadGraphModel(resolveModelUrl());
    activeModel = model;
    return model;
  })().finally(() => {
    if (loadingPromise === promise) {
      loadingPromise = null;
    }
  });

  loadingPromise = promise;
  return promise;
}

function decodeImageElement(blob: Blob): Promise<{ image: HTMLImageElement; revoke: () => void }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    const revoke = () => URL.revokeObjectURL(objectUrl);
    img.onload = () => resolve({ image: img, revoke });
    img.onerror = () => {
      revoke();
      reject(new Error('画像の読み込みに失敗しました'));
    };
    img.src = objectUrl;
  });
}

async function runDefaultAndroidClassification(blob: Blob): Promise<AndroidNsfwCheckResult> {
  const [tf, model, decoded] = await Promise.all([
    import('@tensorflow/tfjs'),
    loadAndroidModel(),
    decodeImageElement(blob),
  ]);
  const { image, revoke } = decoded;
  try {
    const outputTensor = tf.tidy(() => {
      const pixels = tf.browser.fromPixels(image, 3);
      const resized = tf.image.resizeBilinear(pixels, [INPUT_SIZE, INPUT_SIZE], true);
      const normalized = resized.toFloat().sub(INPUT_ZERO_POINT).div(INPUT_SCALE);
      const batched = normalized.expandDims(0);
      const predicted = model.predict(batched);
      return Array.isArray(predicted) ? predicted[0]! : (predicted as Tensor);
    });
    try {
      const data = await outputTensor.data();
      return {
        detectorId: 'nsfw-detector-android',
        detectorLabel: 'nsfw-detector-android',
        predictions: normalizeAndroidPredictions(data),
      };
    } finally {
      outputTensor.dispose();
    }
  } finally {
    revoke();
  }
}

/**
 * 生成画像を nsfw-detector-android（TFLite 変換済み TF.js モデル）でクライアントサイド判定する。
 * 同じ imageId の結果はメモリキャッシュから即座に返す。
 */
export function classifyWithAndroidDetector(image: { id: string; blob: Blob }): Promise<AndroidNsfwCheckResult> {
  const cached = getCachedAndroidNsfwResult(image.id);
  if (cached) return Promise.resolve(cached);

  const task = classifyQueue
    .catch(() => {})
    .then(async () => {
      const rechecked = getCachedAndroidNsfwResult(image.id);
      if (rechecked) return rechecked;
      const fn = customClassifier ?? runDefaultAndroidClassification;
      const result = await fn(image.blob);
      setCachedAndroidNsfwResult(image.id, result);
      return result;
    });

  classifyQueue = task;
  return task;
}

/** テスト用：カスタム推論関数の差し替えとキャッシュ・状態の初期化。 */
export function setAndroidNsfwClassifierForTest(fn: AndroidNsfwClassifierFn | null): void {
  customClassifier = fn;
}

export function resetAndroidNsfwCheckStateForTest(): void {
  resultCache.clear();
  if (activeModel) {
    activeModel.dispose();
    activeModel = null;
  }
  loadingPromise = null;
  classifyQueue = Promise.resolve();
  tfInitialized = false;
  customClassifier = null;
}
