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
});

describe('ViewerSafetyPanel UI', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    resetNsfwCheckStateForTest();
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
  });

  it('非同期判定の結果を上段2・下段3の2段組みで表示する', async () => {
    setNsfwClassifierForTest(async () =>
      makeResult('MobileNetV2', { Drawing: 0.725, Neutral: 0.125, Sexy: 0.08, Hentai: 0.05, Porn: 0.02 }),
    );

    await act(async () => {
      root.render(<ViewerSafetyPanel image={makeImage('img-ui-1')} enabled={true} model="MobileNetV2" />);
    });

    const safeRow = container.querySelector('.viewer-safety-row.is-safe');
    const nsfwRow = container.querySelector('.viewer-safety-row.is-nsfw');
    expect(safeRow?.querySelectorAll('.viewer-safety-item')).toHaveLength(2);
    expect(nsfwRow?.querySelectorAll('.viewer-safety-item')).toHaveLength(3);
    expect(container.textContent).toContain('Drawing');
    expect(container.textContent).toContain('72.5%');
    expect(container.textContent).toContain('Hentai');
    expect(container.textContent).toContain('5.0%');
  });

  it('enabled=false のときは推論せずパネルを表示しない', async () => {
    const spy = vi.fn(async () => makeResult('MobileNetV2'));
    setNsfwClassifierForTest(spy);

    await act(async () => {
      root.render(<ViewerSafetyPanel image={makeImage('img-disabled')} enabled={false} model="MobileNetV2" />);
    });

    expect(container.querySelector('.viewer-safety')).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it('画像切替時に前の画像の遅延レスポンスを破棄し、新しい画像の結果だけ反映する', async () => {
    let resolveFirst!: (value: NsfwCheckResult) => void;
    let resolveSecond!: (value: NsfwCheckResult) => void;
    let callCount = 0;

    setNsfwClassifierForTest(
      () =>
        new Promise<NsfwCheckResult>((resolve) => {
          callCount += 1;
          if (callCount === 1) resolveFirst = resolve;
          else resolveSecond = resolve;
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
      resolveFirst(makeResult('MobileNetV2', { Drawing: 0.11 }));
      await Promise.resolve();
    });
    // img-a の結果で上書きされない
    expect(container.textContent).not.toContain('11.0%');

    await act(async () => {
      resolveSecond(makeResult('MobileNetV2', { Drawing: 0.93 }));
      await Promise.resolve();
    });
    expect(container.textContent).toContain('93.0%');
  });

  it('判定失敗時にエラーを表示し、再試行で回復できる', async () => {
    let attempt = 0;
    setNsfwClassifierForTest(async () => {
      attempt += 1;
      if (attempt === 1) throw new Error('boom');
      return makeResult('MobileNetV2', { Drawing: 0.88 });
    });

    await act(async () => {
      root.render(<ViewerSafetyPanel image={makeImage('img-err')} enabled={true} model="MobileNetV2" />);
    });
    expect(container.textContent).toContain('判定できませんでした');

    const retryBtn = container.querySelector('.viewer-safety-error button') as HTMLButtonElement | null;
    expect(retryBtn).not.toBeNull();

    await act(async () => {
      retryBtn?.click();
    });
    expect(container.textContent).toContain('88.0%');
  });
});

describe('SW プリキャッシュからのモデル重みチャンク除外', () => {
  it('group1-shard と model.min チャンクを precache から除外する', () => {
    const { precache } = buildSwAsset({
      bundle: {
        'index.html': { type: 'asset', source: '<!doctype html>' },
        'assets/index-1111.js': { type: 'chunk', code: '' },
        'assets/group1-shard1of1.min-aaaa.js': { type: 'chunk', code: '' },
        'assets/model.min-bbbb.js': { type: 'chunk', code: '' },
      },
      publicFiles: {},
      template: "const CACHE='__VERSION__';const PRECACHE=__PRECACHE__;const H=__OFFLINE_HTML__;const T=__OFFLINE_TUTORIAL_HTML__;",
    });
    expect(precache).toEqual(['./assets/index-1111.js']);
  });
});
