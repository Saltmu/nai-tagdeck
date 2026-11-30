import type { ModelDefinition, NSFWJS, NSFWJSOptions, PredictionType } from 'nsfwjs/core';
import type { NsfwModelId } from '../types';

export type NsfwClassName = 'Drawing' | 'Neutral' | 'Sexy' | 'Hentai' | 'Porn';

export const SAFE_CLASSES: readonly NsfwClassName[] = ['Drawing', 'Neutral'];
export const NSFW_CLASSES_ORDER: readonly NsfwClassName[] = ['Sexy', 'Hentai', 'Porn'];
export const ALL_NSFW_CLASSES: readonly NsfwClassName[] = [...SAFE_CLASSES, ...NSFW_CLASSES_ORDER];

export interface NsfwCheckResult {
  modelId: NsfwModelId;
  modelLabel: string;
  predictions: Record<NsfwClassName, number>;
}

/** 将来的な別モデル（モデルC: TFLite 等）の追加を見据えた判定器インターフェース。 */
export interface NsfwDetector {
  readonly id: string;
  readonly label: string;
  classify(source: HTMLImageElement): Promise<Record<NsfwClassName, number>>;
  dispose(): void;
}

export interface NsfwModelMeta {
  id: NsfwModelId;
  label: string;
  shortLabel: string;
  hint: string;
  cacheOptions?: NSFWJSOptions;
}

export const NSFW_MODEL_OPTIONS: readonly NsfwModelMeta[] = [
  {
    id: 'MobileNetV2',
    label: 'MobileNetV2（軽量・既定）',
    shortLabel: 'MobileNetV2',
    hint: '約 3.5MB・高速',
    cacheOptions: { size: 224 },
  },
  {
    id: 'MobileNetV2Mid',
    label: 'MobileNetV2Mid（中間）',
    shortLabel: 'MobileNetV2Mid',
    hint: '約 5.6MB・バランス型',
    cacheOptions: { size: 224, type: 'graph' },
  },
  {
    id: 'InceptionV3',
    label: 'InceptionV3（高精度）',
    shortLabel: 'InceptionV3',
    hint: '約 29MB・高精度だが読込が重い',
    cacheOptions: { size: 299 },
  },
];

export function getNsfwModelMeta(modelId: NsfwModelId): NsfwModelMeta {
  return NSFW_MODEL_OPTIONS.find((m) => m.id === modelId) ?? NSFW_MODEL_OPTIONS[0]!;
}

const MAX_RESULT_CACHE = 100;
const resultCache = new Map<string, NsfwCheckResult>();

let activeDetector: NsfwDetector | null = null;
let loadingPromise: { modelId: NsfwModelId; promise: Promise<NsfwDetector> } | null = null;
let classifyQueue: Promise<unknown> = Promise.resolve();
let tfInitialized = false;

export type NsfwClassifierFn = (blob: Blob, modelId: NsfwModelId) => Promise<NsfwCheckResult>;
let customClassifier: NsfwClassifierFn | null = null;

function cacheKey(imageId: string, modelId: NsfwModelId): string {
  return `${modelId}:${imageId}`;
}

export function getCachedNsfwResult(imageId: string, modelId: NsfwModelId): NsfwCheckResult | null {
  return resultCache.get(cacheKey(imageId, modelId)) ?? null;
}

function setCachedNsfwResult(imageId: string, modelId: NsfwModelId, result: NsfwCheckResult): void {
  const key = cacheKey(imageId, modelId);
  if (resultCache.has(key)) resultCache.delete(key);
  resultCache.set(key, result);
  while (resultCache.size > MAX_RESULT_CACHE) {
    const oldest = resultCache.keys().next().value;
    if (oldest === undefined) break;
    resultCache.delete(oldest);
  }
}

export function normalizePredictions(raw: readonly PredictionType[]): Record<NsfwClassName, number> {
  const map: Record<NsfwClassName, number> = {
    Drawing: 0,
    Neutral: 0,
    Sexy: 0,
    Hentai: 0,
    Porn: 0,
  };
  for (const item of raw) {
    if (item.className in map) {
      const clamped = Number.isFinite(item.probability) ? Math.min(1, Math.max(0, item.probability)) : 0;
      map[item.className as NsfwClassName] = clamped;
    }
  }
  return map;
}

async function importModelDefinition(modelId: NsfwModelId): Promise<ModelDefinition> {
  switch (modelId) {
    case 'MobileNetV2': {
      const mod = await import('nsfwjs/models/mobilenet_v2');
      return mod.MobileNetV2Model;
    }
    case 'MobileNetV2Mid': {
      const mod = await import('nsfwjs/models/mobilenet_v2_mid');
      return mod.MobileNetV2MidModel;
    }
    case 'InceptionV3': {
      const mod = await import('nsfwjs/models/inception_v3');
      return mod.InceptionV3Model;
    }
  }
}

async function loadNsfwJsModel(modelId: NsfwModelId): Promise<NSFWJS> {
  const [tf, core] = await Promise.all([import('@tensorflow/tfjs'), import('nsfwjs/core')]);
  if (!tfInitialized) {
    tf.enableProdMode();
    await tf.ready();
    tfInitialized = true;
  }

  const meta = getNsfwModelMeta(modelId);
  const idbPath = `indexeddb://nai-tagdeck-nsfw-${modelId}`;
  const supportsIdbCache = typeof indexedDB !== 'undefined' && meta.cacheOptions?.type !== 'graph';

  if (supportsIdbCache) {
    try {
      return await core.load(idbPath, meta.cacheOptions);
    } catch {
      // キャッシュ未作成または破損時はバンドルモデルから読み込み直す
    }
  }

  const definition = await importModelDefinition(modelId);
  const loaded = await core.load(modelId, { modelDefinitions: [definition] });

  if (supportsIdbCache && typeof loaded.model?.save === 'function') {
    try {
      await loaded.model.save(idbPath);
    } catch {
      // IndexedDB 保存失敗は致命的ではないため無視する
    }
  }

  return loaded;
}

async function createNsfwJsDetector(modelId: NsfwModelId): Promise<NsfwDetector> {
  const meta = getNsfwModelMeta(modelId);
  const model = await loadNsfwJsModel(modelId);
  return {
    id: modelId,
    label: `nsfwjs · ${meta.shortLabel}`,
    async classify(source: HTMLImageElement) {
      const raw = await model.classify(source, 5);
      return normalizePredictions(raw);
    },
    dispose() {
      model.dispose();
    },
  };
}

async function getDetector(modelId: NsfwModelId): Promise<NsfwDetector> {
  if (activeDetector && activeDetector.id === modelId) {
    return activeDetector;
  }
  if (loadingPromise && loadingPromise.modelId === modelId) {
    return loadingPromise.promise;
  }

  const promise = createNsfwJsDetector(modelId)
    .then((detector) => {
      if (activeDetector && activeDetector.id !== modelId) {
        activeDetector.dispose();
      }
      activeDetector = detector;
      if (loadingPromise?.promise === promise) {
        loadingPromise = null;
      }
      return detector;
    })
    .catch((err) => {
      if (loadingPromise?.promise === promise) {
        loadingPromise = null;
      }
      throw err;
    });

  loadingPromise = { modelId, promise };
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

async function runDefaultClassification(blob: Blob, modelId: NsfwModelId): Promise<NsfwCheckResult> {
  const detector = await getDetector(modelId);
  const { image, revoke } = await decodeImageElement(blob);
  try {
    const predictions = await detector.classify(image);
    return {
      modelId,
      modelLabel: detector.label,
      predictions,
    };
  } finally {
    revoke();
  }
}

/**
 * 生成画像をクライアントサイドで NSFW 判定する。
 * 同じ (imageId, modelId) の結果はメモリキャッシュから即座に返す。
 */
export function classifyGeneratedImage(
  image: { id: string; blob: Blob },
  modelId: NsfwModelId,
): Promise<NsfwCheckResult> {
  const cached = getCachedNsfwResult(image.id, modelId);
  if (cached) return Promise.resolve(cached);

  const task = classifyQueue
    .catch(() => {})
    .then(async () => {
      const rechecked = getCachedNsfwResult(image.id, modelId);
      if (rechecked) return rechecked;
      const fn = customClassifier ?? runDefaultClassification;
      const result = await fn(image.blob, modelId);
      setCachedNsfwResult(image.id, modelId, result);
      return result;
    });

  classifyQueue = task;
  return task;
}

/** テスト用：カスタム推論関数の差し替えとキャッシュ・状態の初期化。 */
export function setNsfwClassifierForTest(fn: NsfwClassifierFn | null): void {
  customClassifier = fn;
}

export function resetNsfwCheckStateForTest(): void {
  resultCache.clear();
  if (activeDetector) {
    activeDetector.dispose();
    activeDetector = null;
  }
  loadingPromise = null;
  classifyQueue = Promise.resolve();
  tfInitialized = false;
  customClassifier = null;
}
