// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGenerator, type Generator } from '../src/hooks/useGenerator';
import type { NewImage } from '../src/hooks/useImages';
import { DEFAULT_GENERATION } from '../src/lib/generation';
import type {
  GenerationProvider,
  GenerationProviderInput,
  GenerationProviderOutput,
} from '../src/lib/generationProvider';
import type { PreciseReferenceItem } from '../src/lib/referenceImage';

const {
  mockRequestImages,
  mockPrepareReferenceImageBase64,
  mockPrepareInpaintBaseImageBase64,
  mockCreateInpaintMaskBase64,
} = vi.hoisted(() => ({
  mockRequestImages: vi.fn(),
  mockPrepareReferenceImageBase64: vi.fn<(blob: Blob) => Promise<string>>(),
  mockPrepareInpaintBaseImageBase64: vi.fn<(blob: Blob, width: number, height: number) => Promise<string>>(),
  mockCreateInpaintMaskBase64: vi.fn<() => string>(),
}));

vi.mock('../src/lib/novelai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/novelai')>();
  return {
    ...actual,
    requestImages: mockRequestImages,
  };
});

vi.mock('../src/lib/referenceImage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/referenceImage')>();
  return {
    ...actual,
    prepareReferenceImageBase64: mockPrepareReferenceImageBase64,
  };
});

vi.mock('../src/lib/inpaint', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/inpaint')>();
  return {
    ...actual,
    prepareInpaintBaseImageBase64: mockPrepareInpaintBaseImageBase64,
    createInpaintMaskBase64: mockCreateInpaintMaskBase64,
  };
});

import { emptyMaskHistory, InpaintImageError, pushMaskStroke } from '../src/lib/inpaint';
import { NovelAIError } from '../src/lib/novelai';
import { novelaiGenerationProvider } from '../src/lib/novelaiProvider';
import { ReferenceImageError } from '../src/lib/referenceImage';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeReference(overrides: Partial<PreciseReferenceItem> = {}): PreciseReferenceItem {
  return {
    id: 'ref-1',
    blob: new Blob(['ref'], { type: 'image/png' }),
    previewUrl: 'blob:ref-1',
    name: 'ref.png',
    type: 'character',
    strength: 1.25,
    enabled: true,
    ...overrides,
  };
}

describe('useGenerator と GenerationProvider 境界', () => {
  let root: Root;
  let generator: Generator;
  let onImages: ReturnType<typeof vi.fn<(images: NewImage[]) => void>>;
  let onSuccess: ReturnType<typeof vi.fn<() => void>>;

  function Harness({ provider }: { provider: GenerationProvider }) {
    generator = useGenerator(onImages, onSuccess, provider);
    return null;
  }

  beforeEach(() => {
    onImages = vi.fn<(images: NewImage[]) => void>();
    onSuccess = vi.fn<() => void>();
    root = createRoot(document.createElement('div'));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('任意の生成プロバイダへ共通入力と AbortSignal を渡し、ImageResult と履歴メタデータを記録する', async () => {
    const firstBlob = new Blob(['img-1'], { type: 'image/png' });
    const secondBlob = new Blob(['img-2'], { type: 'image/png' });
    const mockGenerate = vi.fn<(input: GenerationProviderInput, signal: AbortSignal) => Promise<GenerationProviderOutput>>();
    mockGenerate.mockResolvedValueOnce({
      images: [{ blob: firstBlob, seed: 777 }, { blob: secondBlob }],
      metadata: {
        seed: 123,
        width: 1024,
        height: 1024,
        prompt: '(1girl:1.2)',
        negativePrompt: 'lowres',
        characterDetails: [{ prompt: 'blue eyes', negative: 'blurry' }],
        params: {
          mode: 'anime',
          steps: 20,
          scale: 5,
          sampler: 'euler',
          noiseSchedule: 'karras',
          cfgRescale: 0,
          dynamicThresholding: false,
        },
      },
    });
    const provider: GenerationProvider = {
      id: 'mock-local',
      generate: mockGenerate,
      describeError: vi.fn(() => 'mock error'),
    };

    await act(async () => {
      root.render(
        <StrictMode>
          <Harness provider={provider} />
        </StrictMode>,
      );
    });

    await act(async () => {
      await generator.generate({
        prompt: '1.2::1girl::',
        negative: 'lowres',
        characters: [{ prompt: 'blue eyes', negative: 'blurry' }],
        settings: { ...DEFAULT_GENERATION, seed: 123 },
      });
    });

    expect(mockGenerate).toHaveBeenCalledTimes(1);
    const [receivedInput, receivedSignal] = mockGenerate.mock.calls[0]!;
    expect(receivedInput.token).toBeUndefined();
    expect(receivedInput.prompt).toBe('1.2::1girl::');
    expect(receivedSignal).toBeInstanceOf(AbortSignal);
    expect(receivedSignal.aborted).toBe(false);

    expect(onImages).toHaveBeenCalledTimes(1);
    const recorded = onImages.mock.calls[0]![0];
    expect(recorded).toHaveLength(2);
    expect(recorded[0]).toMatchObject({
      blob: firstBlob,
      seed: 777,
      width: 1024,
      height: 1024,
      prompt: '(1girl:1.2)',
      negativePrompt: 'lowres',
      characterPrompts: ['blue eyes'],
      characterDetails: [{ prompt: 'blue eyes', negative: 'blurry' }],
    });
    expect(recorded[1]).toMatchObject({
      blob: secondBlob,
      seed: 123,
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(generator.generating).toBe(false);
    expect(generator.error).toBeNull();
  });

  it('失敗時は開始時のプロバイダの describeError でエラー表示し、中断・アンマウント時はエラーや履歴を出さない', async () => {
    const first = deferred<GenerationProviderOutput>();
    const firstProvider: GenerationProvider = {
      id: 'first',
      generate: vi.fn(() => first.promise),
      describeError: vi.fn(() => 'プロバイダAのエラー'),
    };
    const secondProvider: GenerationProvider = {
      id: 'second',
      generate: vi.fn(),
      describeError: vi.fn(() => 'プロバイダBのエラー'),
    };

    await act(async () => {
      root.render(<Harness provider={firstProvider} />);
    });

    let pending!: Promise<void>;
    await act(async () => {
      pending = generator.generate({
        prompt: '1girl',
        negative: '',
        characters: [],
        settings: DEFAULT_GENERATION,
      });
    });
    expect(generator.generating).toBe(true);

    // 実行中にプロバイダが切り替わっても、開始時のプロバイダでエラー文言を作る
    await act(async () => {
      root.render(<Harness provider={secondProvider} />);
    });
    await act(async () => {
      first.reject(new Error('boom'));
      await pending;
    });
    expect(generator.generating).toBe(false);
    expect(generator.error).toBe('プロバイダAのエラー');
    expect(firstProvider.describeError).toHaveBeenCalledTimes(1);
    expect(secondProvider.describeError).not.toHaveBeenCalled();
    expect(onImages).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();

    // 手動キャンセル時は AbortSignal が中断され、エラーにならない
    let capturedSignal!: AbortSignal;
    const cancelDeferred = deferred<GenerationProviderOutput>();
    const cancelProvider: GenerationProvider = {
      id: 'cancelable',
      generate: vi.fn((_input, signal) => {
        capturedSignal = signal;
        return cancelDeferred.promise;
      }),
      describeError: vi.fn(() => 'should not be called'),
    };
    await act(async () => {
      root.render(<Harness provider={cancelProvider} />);
    });

    let cancelPending!: Promise<void>;
    await act(async () => {
      cancelPending = generator.generate({
        prompt: '1girl',
        negative: '',
        characters: [],
        settings: DEFAULT_GENERATION,
      });
    });
    await act(async () => {
      generator.cancel();
      cancelDeferred.resolve({
        images: [{ blob: new Blob(['late'], { type: 'image/png' }), seed: 1 }],
        metadata: {
          seed: 1,
          width: 832,
          height: 1216,
          prompt: '1girl',
          negativePrompt: '',
          characterDetails: [],
          params: {
            mode: 'anime',
            steps: 28,
            scale: 5,
            sampler: 'k_euler_ancestral',
            noiseSchedule: 'karras',
            cfgRescale: 0,
            dynamicThresholding: false,
          },
        },
      });
      await cancelPending;
    });
    expect(capturedSignal.aborted).toBe(true);
    expect(generator.generating).toBe(false);
    expect(generator.error).toBeNull();
    expect(cancelProvider.describeError).not.toHaveBeenCalled();
    expect(onImages).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });
});

describe('novelaiGenerationProvider', () => {
  beforeEach(() => {
    mockRequestImages.mockReset();
    mockPrepareReferenceImageBase64.mockReset();
    mockPrepareInpaintBaseImageBase64.mockReset();
    mockCreateInpaintMaskBase64.mockReset();
    mockRequestImages.mockResolvedValue([{ blob: new Blob(['ok'], { type: 'image/png' }), seed: 99 }]);
    mockPrepareReferenceImageBase64.mockResolvedValue('REF_B64');
    mockPrepareInpaintBaseImageBase64.mockResolvedValue('INPAINT_IMG_B64');
    mockCreateInpaintMaskBase64.mockReturnValue('INPAINT_MASK_B64');
  });

  it('通常生成・キャラクター座標・toParams 正規化・認証トークンを NovelAI 側で組み立てる', async () => {
    const controller = new AbortController();
    const out = await novelaiGenerationProvider.generate(
      {
        token: 'pst-valid',
        prompt: '1girl',
        negative: 'lowres',
        characters: [
          { prompt: 'fox', negative: 'alias', center: { x: 0.25, y: 0.75 } },
          { prompt: 'cat', negative: '' },
        ],
        settings: {
          ...DEFAULT_GENERATION,
          mode: 'furry',
          steps: 99,
          scale: 6.34,
          sampler: 'k_euler',
          noiseSchedule: 'exponential',
          seed: 42,
          cfgRescale: 0.345,
          dynamicThresholding: true,
        },
      },
      controller.signal,
    );

    expect(mockRequestImages).toHaveBeenCalledTimes(1);
    const [token, body, signal] = mockRequestImages.mock.calls[0]!;
    expect(token).toBe('pst-valid');
    expect(signal).toBe(controller.signal);
    expect(body.input).toBe('fur dataset, 1girl');
    expect(body.parameters.steps).toBe(50);
    expect(body.parameters.scale).toBe(6.3);
    expect(body.parameters.use_coords).toBe(true);

    expect(out.images).toHaveLength(1);
    expect(out.metadata).toEqual({
      seed: 42,
      width: 832,
      height: 1216,
      prompt: 'fur dataset, 1girl',
      negativePrompt: 'lowres',
      characterDetails: [
        { prompt: 'fox', negative: 'alias', center: { x: 0.25, y: 0.75 } },
        { prompt: 'cat', negative: '', center: { x: 0.5, y: 0.5 } },
      ],
      params: {
        mode: 'furry',
        steps: 50,
        scale: 6.3,
        sampler: 'k_euler',
        noiseSchedule: 'exponential',
        cfgRescale: 0.35,
        dynamicThresholding: true,
      },
    });
  });

  it('精密参照は ON のみ変換して送信し、インペイント時は精密参照を除外してマスクを組み立てる', async () => {
    const controller = new AbortController();
    const enabledRef = makeReference({ id: 'on', enabled: true, type: 'outfit', strength: 2.5 });
    const disabledRef = makeReference({ id: 'off', enabled: false });

    await novelaiGenerationProvider.generate(
      {
        token: 'pst-valid',
        prompt: '1girl',
        negative: '',
        characters: [],
        settings: { ...DEFAULT_GENERATION, seed: 10 },
        references: [enabledRef, disabledRef],
      },
      controller.signal,
    );

    expect(mockPrepareReferenceImageBase64).toHaveBeenCalledTimes(1);
    const refBody = mockRequestImages.mock.calls[0]![1];
    expect(refBody.parameters.director_reference_images).toEqual(['REF_B64']);
    expect(refBody.parameters.director_reference_strength_values).toEqual([2.5]);

    const maskHistory = pushMaskStroke(emptyMaskHistory(), {
      tool: 'brush',
      radius: 12,
      points: [{ x: 32, y: 32 }],
    });
    const inpaintOut = await novelaiGenerationProvider.generate(
      {
        token: 'pst-valid',
        prompt: '1girl',
        negative: '',
        characters: [],
        settings: { ...DEFAULT_GENERATION, seed: 11 },
        references: [enabledRef],
        inpaintSource: {
          sourceBlob: new Blob(['base'], { type: 'image/png' }),
          maskHistory,
          width: 640,
          height: 512,
          strength: 0.65,
          addOriginalImage: false,
        },
      },
      controller.signal,
    );

    expect(mockPrepareReferenceImageBase64).toHaveBeenCalledTimes(1);
    expect(mockPrepareInpaintBaseImageBase64).toHaveBeenCalledTimes(1);
    expect(mockCreateInpaintMaskBase64).toHaveBeenCalledTimes(1);
    const inpaintBody = mockRequestImages.mock.calls[1]![1];
    expect(inpaintBody.action).toBe('infill');
    expect(inpaintBody.parameters.image).toBe('INPAINT_IMG_B64');
    expect(inpaintBody.parameters.mask).toBe('INPAINT_MASK_B64');
    expect(inpaintBody.parameters).not.toHaveProperty('director_reference_images');
    expect(inpaintOut.metadata.width).toBe(640);
    expect(inpaintOut.metadata.height).toBe(512);
  });

  it('インペイント前処理失敗・参照エラー・NovelAI エラー・タイムアウトを適切に変換する', async () => {
    mockPrepareInpaintBaseImageBase64.mockRejectedValueOnce(new Error('raw decode error'));
    const maskHistory = pushMaskStroke(emptyMaskHistory(), {
      tool: 'brush',
      radius: 8,
      points: [{ x: 10, y: 10 }],
    });

    await expect(
      novelaiGenerationProvider.generate(
        {
          token: 'pst-valid',
          prompt: '1girl',
          negative: '',
          characters: [],
          settings: DEFAULT_GENERATION,
          inpaintSource: {
            sourceBlob: new Blob(['bad'], { type: 'image/png' }),
            maskHistory,
            width: 512,
            height: 512,
            strength: 0.7,
            addOriginalImage: true,
          },
        },
        new AbortController().signal,
      ),
    ).rejects.toThrow('インペイント用の画像を準備できませんでした');

    expect(novelaiGenerationProvider.describeError(new InpaintImageError('マスク準備エラー'))).toBe('マスク準備エラー');
    expect(novelaiGenerationProvider.describeError(new ReferenceImageError('参照画像エラー'))).toBe('参照画像エラー');
    expect(novelaiGenerationProvider.describeError(new NovelAIError(401, 'Unauthorized'))).toContain('トークン');
    expect(novelaiGenerationProvider.describeError(new DOMException('timeout', 'TimeoutError'))).toContain('タイムアウト');
  });
});
