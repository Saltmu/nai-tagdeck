// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ViewerSafetyPanel } from '../src/components/ViewerSafetyPanel';
import type { GeneratedImage } from '../src/hooks/useImages';
import {
  classifyGeneratedImage,
  normalizePredictions,
  resetNsfwCheckStateForTest,
  setNsfwClassifierForTest,
  type NsfwCheckResult,
} from '../src/lib/nsfwCheck';
import {
  classifyWithAndroidDetector,
  normalizeAndroidPredictions,
  resetAndroidNsfwCheckStateForTest,
  setAndroidNsfwClassifierForTest,
  type AndroidNsfwCheckResult,
} from '../src/lib/nsfwDetectorAndroid';
import { DEFAULT_SETTINGS, isDefaultSettings, normalizeSettings } from '../src/lib/settings';
import { buildSwAsset } from '../vite.config';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function makeImage(id: string): GeneratedImage {
  return {
    id,
    url: `blob:${id}`,
    blob: new Blob(['dummy'], { type: 'image/png' }),
    seed: 1,
    width: 512,
    height: 512,
    prompt: '1girl',
    characterPrompts: [],
    createdAt: 1_700_000_000_000,
    downloaded: false,
    pinned: false,
  };
}

function makeResult(
  modelId: NsfwCheckResult['modelId'],
  overrides: Partial<NsfwCheckResult['predictions']> = {},
): NsfwCheckResult {
  return {
    modelId,
    modelLabel: `nsfwjs · ${modelId}`,
    predictions: {
      Drawing: 0.85,
      Neutral: 0.05,
      Sexy: 0.06,
      Hentai: 0.03,
      Porn: 0.01,
      ...overrides,
    },
  };
}

function makeAndroidResult(overrides: Partial<AndroidNsfwCheckResult['predictions']> = {}): AndroidNsfwCheckResult {
  return {
    detectorId: 'nsfw-detector-android',
    detectorLabel: 'nsfw-detector-android',
    predictions: {
      nonnude: 0.91,
      nude: 0.09,
      ...overrides,
    },
  };
}

describe('NSFW 設定の正規化と後方互換性', () => {
  it('旧データに NSFW 設定がない場合は既定値で補完する', () => {
    const normalized = normalizeSettings({ weightSyntax: 'brace', theme: 'dark' });
    expect(normalized.nsfwCheckEnabled).toBe(true);
    expect(normalized.nsfwModel).toBe('MobileNetV2');
    expect(isDefaultSettings(DEFAULT_SETTINGS)).toBe(true);
  });

  it('不正な nsfwModel は MobileNetV2 にフォールバックする', () => {
    const normalized = normalizeSettings({ nsfwCheckEnabled: false, nsfwModel: 'UnknownModel' });
    expect(normalized.nsfwCheckEnabled).toBe(false);
    expect(normalized.nsfwModel).toBe('MobileNetV2');
  });

  it('有効な nsfwModel を保持する', () => {
    const normalized = normalizeSettings({ nsfwCheckEnabled: true, nsfwModel: 'InceptionV3' });
    expect(normalized.nsfwModel).toBe('InceptionV3');
    expect(isDefaultSettings(normalized)).toBe(false);
  });
});

describe('nsfwCheck 推論ユーティリティとキャッシュ', () => {
  afterEach(() => {
    resetNsfwCheckStateForTest();
    resetAndroidNsfwCheckStateForTest();
  });

  it('normalizePredictions が 0〜1 へクランプし欠損クラスを 0 で埋める', () => {
    const map = normalizePredictions([
      { className: 'Drawing', probability: 1.2 },
      { className: 'Hentai', probability: -0.3 },
      { className: 'Sexy', probability: Number.NaN },
    ]);
    expect(map).toEqual({
      Drawing: 1,
      Neutral: 0,
      Sexy: 0,
      Hentai: 0,
      Porn: 0,
    });
  });

  it('normalizeAndroidPredictions が 0〜1 へクランプし欠損・NaN を 0 にする', () => {
    expect(normalizeAndroidPredictions([1.4, -0.2])).toEqual({ nonnude: 1, nude: 0 });
    expect(normalizeAndroidPredictions([Number.NaN])).toEqual({ nonnude: 0, nude: 0 });
  });

  it('同じ (image.id, model) はキャッシュし、モデルが変われば再推論する', async () => {
    const spy = vi.fn(async (_blob: Blob, modelId: NsfwCheckResult['modelId']) => makeResult(modelId));
    setNsfwClassifierForTest(spy);

    const img = makeImage('img-cache-1');
    const r1 = await classifyGeneratedImage(img, 'MobileNetV2');
    const r2 = await classifyGeneratedImage(img, 'MobileNetV2');
    expect(r1).toEqual(r2);
    expect(spy).toHaveBeenCalledTimes(1);

    const r3 = await classifyGeneratedImage(img, 'MobileNetV2Mid');
    expect(r3.modelId).toBe('MobileNetV2Mid');
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('nsfw-detector-android も image.id 単位で結果をキャッシュする', async () => {
    const spy = vi.fn(async () => makeAndroidResult({ nonnude: 0.77, nude: 0.23 }));
    setAndroidNsfwClassifierForTest(spy);

    const img = makeImage('img-android-cache');
    const r1 = await classifyWithAndroidDetector(img);
    const r2 = await classifyWithAndroidDetector(img);
    expect(r1).toEqual(r2);
    expect(r1.predictions).toEqual({ nonnude: 0.77, nude: 0.23 });
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('ViewerSafetyPanel UI（nsfwjs + nsfw-detector-android 同時表示）', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    resetNsfwCheckStateForTest();
    resetAndroidNsfwCheckStateForTest();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    resetNsfwCheckStateForTest();
    resetAndroidNsfwCheckStateForTest();
  });

  it('nsfwjs（上段2・下段3）と nsfw-detector-android（2列）の結果を同時に表示する', async () => {
    setNsfwClassifierForTest(async () =>
      makeResult('MobileNetV2', { Drawing: 0.725, Neutral: 0.125, Sexy: 0.08, Hentai: 0.05, Porn: 0.02 }),
    );
    setAndroidNsfwClassifierForTest(async () => makeAndroidResult({ nonnude: 0.885, nude: 0.115 }));

    await act(async () => {
      root.render(<ViewerSafetyPanel image={makeImage('img-ui-1')} enabled={true} model="MobileNetV2" />);
    });

    const safeRow = container.querySelector('.viewer-safety-row.is-safe');
    const nsfwRow = container.querySelector('.viewer-safety-row.is-nsfw');
    const binaryRow = container.querySelector('.viewer-safety-row.is-binary');
    expect(safeRow?.querySelectorAll('.viewer-safety-item')).toHaveLength(2);
    expect(nsfwRow?.querySelectorAll('.viewer-safety-item')).toHaveLength(3);
    expect(binaryRow?.querySelectorAll('.viewer-safety-item')).toHaveLength(2);

    expect(container.textContent).toContain('Drawing');
    expect(container.textContent).toContain('72.5%');
    expect(container.textContent).toContain('Hentai');
    expect(container.textContent).toContain('5.0%');
    expect(container.textContent).toContain('nsfw-detector-android');
    expect(container.textContent).toContain('nonnude');
    expect(container.textContent).toContain('88.5%');
    expect(container.textContent).toContain('nude');
    expect(container.textContent).toContain('11.5%');
  });

  it('enabled=false のときは両モデルとも推論せずパネルを表示しない', async () => {
    const spyJs = vi.fn(async () => makeResult('MobileNetV2'));
    const spyAndroid = vi.fn(async () => makeAndroidResult());
    setNsfwClassifierForTest(spyJs);
    setAndroidNsfwClassifierForTest(spyAndroid);

    await act(async () => {
      root.render(<ViewerSafetyPanel image={makeImage('img-disabled')} enabled={false} model="MobileNetV2" />);
    });

    expect(container.querySelector('.viewer-safety')).toBeNull();
    expect(spyJs).not.toHaveBeenCalled();
    expect(spyAndroid).not.toHaveBeenCalled();
  });

  it('画像切替時に前の画像の遅延レスポンスを破棄し、新しい画像の結果だけ反映する', async () => {
    let resolveFirstJs!: (value: NsfwCheckResult) => void;
    let resolveSecondJs!: (value: NsfwCheckResult) => void;
    let jsCount = 0;
    setNsfwClassifierForTest(
      () =>
        new Promise<NsfwCheckResult>((resolve) => {
          jsCount += 1;
          if (jsCount === 1) resolveFirstJs = resolve;
          else resolveSecondJs = resolve;
        }),
    );

    let resolveFirstAndroid!: (value: AndroidNsfwCheckResult) => void;
    let resolveSecondAndroid!: (value: AndroidNsfwCheckResult) => void;
    let androidCount = 0;
    setAndroidNsfwClassifierForTest(
      () =>
        new Promise<AndroidNsfwCheckResult>((resolve) => {
          androidCount += 1;
          if (androidCount === 1) resolveFirstAndroid = resolve;
          else resolveSecondAndroid = resolve;
        }),
    );

    await act(async () => {
      root.render(<ViewerSafetyPanel image={makeImage('img-a')} enabled={true} model="MobileNetV2" />);
    });
    expect(container.textContent).toContain('判定中…');

    await act(async () => {
      root.render(<ViewerSafetyPanel image={makeImage('img-b')} enabled={true} model="MobileNetV2" />);
    });

    await act(async () => {
      resolveFirstJs(makeResult('MobileNetV2', { Drawing: 0.11 }));
      resolveFirstAndroid(makeAndroidResult({ nonnude: 0.22, nude: 0.78 }));
      await Promise.resolve();
    });
    expect(container.textContent).not.toContain('11.0%');
    expect(container.textContent).not.toContain('22.0%');

    await act(async () => {
      resolveSecondJs(makeResult('MobileNetV2', { Drawing: 0.93 }));
      resolveSecondAndroid(makeAndroidResult({ nonnude: 0.96, nude: 0.04 }));
      await Promise.resolve();
    });
    expect(container.textContent).toContain('93.0%');
    expect(container.textContent).toContain('96.0%');
  });

  it('片方の判定器が失敗してももう片方は表示を維持し、失敗側のみ独立して再試行できる', async () => {
    const jsSpy = vi.fn(async () => makeResult('MobileNetV2', { Drawing: 0.84 }));
    let androidAttempt = 0;
    const androidSpy = vi.fn(async () => {
      androidAttempt += 1;
      if (androidAttempt === 1) throw new Error('android failed');
      return makeAndroidResult({ nonnude: 0.79, nude: 0.21 });
    });

    setNsfwClassifierForTest(jsSpy);
    setAndroidNsfwClassifierForTest(androidSpy);

    await act(async () => {
      root.render(<ViewerSafetyPanel image={makeImage('img-partial-err')} enabled={true} model="MobileNetV2" />);
    });

    const jsSection = container.querySelector('[data-detector="nsfwjs"]')!;
    const androidSection = container.querySelector('[data-detector="nsfw-detector-android"]')!;
    expect(jsSection.textContent).toContain('84.0%');
    expect(androidSection.textContent).toContain('判定できませんでした');

    const retryBtn = androidSection.querySelector<HTMLButtonElement>('.viewer-safety-error button');
    expect(retryBtn).not.toBeNull();

    await act(async () => {
      retryBtn?.click();
    });

    expect(androidSection.textContent).toContain('79.0%');
    expect(jsSpy).toHaveBeenCalledTimes(1);
    expect(androidSpy).toHaveBeenCalledTimes(2);
  });
});

describe('SW プリキャッシュからのモデル重み除外', () => {
  it('group1-shard・model.min チャンクおよび public/models/ 配下を precache から除外する', () => {
    const { precache } = buildSwAsset({
      bundle: {
        'index.html': { type: 'asset', source: '<!doctype html>' },
        'assets/index-1111.js': { type: 'chunk', code: '' },
        'assets/group1-shard1of1.min-aaaa.js': { type: 'chunk', code: '' },
        'assets/model.min-bbbb.js': { type: 'chunk', code: '' },
      },
      publicFiles: {
        'manifest.webmanifest': '{}',
        'models/nsfw-detector-android/model.json': '{}',
        'models/nsfw-detector-android/group1-shard1of1.bin': new Uint8Array([1, 2, 3]),
      },
      template: "const CACHE='__VERSION__';const PRECACHE=__PRECACHE__;const H=__OFFLINE_HTML__;const T=__OFFLINE_TUTORIAL_HTML__;",
    });
    expect(precache).toEqual(['./assets/index-1111.js', './manifest.webmanifest']);
  });
});
