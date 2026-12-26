// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GenerateBar } from '../src/components/GenerateBar';
import { useGenerationControls } from '../src/hooks/useGenerationControls';
import { useGenerator, type Generator } from '../src/hooks/useGenerator';
import type { NewImage } from '../src/hooks/useImages';
import type { InpaintSession } from '../src/hooks/useInpaintSession';
import { DEFAULT_GENERATION } from '../src/lib/generation';
import { DEFAULT_SETTINGS } from '../src/lib/settings';
import type { PreciseReferenceItem } from '../src/lib/referenceImage';

const { mockPrepareInpaintBaseImageBase64, mockCreateInpaintMaskBase64, mockRequestImages } = vi.hoisted(() => ({
  mockPrepareInpaintBaseImageBase64: vi.fn<(blob: Blob, width: number, height: number) => Promise<string>>(),
  mockCreateInpaintMaskBase64: vi.fn<() => string>(),
  mockRequestImages: vi.fn(),
}));

vi.mock('../src/lib/inpaint', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/inpaint')>();
  return {
    ...actual,
    prepareInpaintBaseImageBase64: mockPrepareInpaintBaseImageBase64,
    createInpaintMaskBase64: mockCreateInpaintMaskBase64,
  };
});

vi.mock('../src/lib/novelai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/novelai')>();
  return {
    ...actual,
    requestImages: mockRequestImages,
  };
});

import { emptyMaskHistory, InpaintImageError, pushMaskStroke } from '../src/lib/inpaint';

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

function makeInpaintSession(overrides: Partial<InpaintSession> = {}): InpaintSession {
  return {
    sourceBlob: new Blob(['source'], { type: 'image/png' }),
    sourceUrl: 'blob:inpaint-source',
    width: 640,
    height: 512,
    originalWidth: 640,
    originalHeight: 512,
    resized: false,
    name: 'base.png',
    maskHistory: pushMaskStroke(emptyMaskHistory(), {
      tool: 'brush',
      radius: 16,
      points: [{ x: 100, y: 100 }],
    }),
    strength: 0.75,
    addOriginalImage: false,
    brushRadius: 16,
    maskColor: 'red',
    maskOpacity: 0.5,
    enabled: true,
    ...overrides,
  };
}

describe('インペイント生成の準備開始から送信完了までの一元管理', () => {
  let container: HTMLDivElement;
  let root: Root;
  let generator: Generator;
  let controls: ReturnType<typeof useGenerationControls>;
  let onImages: ReturnType<typeof vi.fn<(images: NewImage[]) => void>>;
  let onSuccess: ReturnType<typeof vi.fn<() => void>>;
  let show: ReturnType<typeof vi.fn<(message: string, duration?: number) => void>>;

  function Harness({
    inpaintSession,
    activeReferences = [],
  }: {
    inpaintSession: InpaintSession | null;
    activeReferences?: readonly PreciseReferenceItem[];
  }) {
    generator = useGenerator(onImages, onSuccess);
    controls = useGenerationControls({
      generator,
      token: 'pst-valid',
      basePrompt: '1girl',
      characterPrompts: [],
      negativePrompt: 'lowres',
      settings: DEFAULT_SETTINGS,
      generation: { ...DEFAULT_GENERATION, seed: 42 },
      activeReferences,
      activeInpaint: inpaintSession,
      show,
      onOpenSettings: vi.fn(),
    });
    return (
      <GenerateBar
        generation={{ ...DEFAULT_GENERATION, seed: 42 }}
        onGenerationChange={vi.fn()}
        generator={generator}
        token={{ token: 'pst-valid', storage: 'session', save: vi.fn(), clear: vi.fn() }}
        blocker={controls.blocker}
        onGenerate={controls.startGenerate}
        inpaintSession={inpaintSession}
        activeReferences={activeReferences}
      />
    );
  }

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    onImages = vi.fn<(images: NewImage[]) => void>();
    onSuccess = vi.fn<() => void>();
    show = vi.fn<(message: string, duration?: number) => void>();
    mockPrepareInpaintBaseImageBase64.mockReset();
    mockCreateInpaintMaskBase64.mockReset();
    mockRequestImages.mockReset();
    mockCreateInpaintMaskBase64.mockReturnValue('MASK_B64');
    mockRequestImages.mockResolvedValue([{ blob: new Blob(['out'], { type: 'image/png' }), seed: 42 }]);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  const submitButton = () => container.querySelector<HTMLButtonElement>('button.btn-primary')!;
  const cancelButton = () =>
    [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '中止');

  it('準備中は生成中表示・開始無効・中止可能となり、再クリックや Ctrl/⌘+Enter で二重実行せず、中止後は変換完了しても送信しない', async () => {
    const firstPrep = deferred<string>();
    mockPrepareInpaintBaseImageBase64.mockReturnValueOnce(firstPrep.promise);
    const session = makeInpaintSession();

    await act(async () => {
      root.render(
        <StrictMode>
          <Harness inpaintSession={session} />
        </StrictMode>,
      );
    });

    await act(async () => {
      submitButton().click();
    });

    expect(mockPrepareInpaintBaseImageBase64).toHaveBeenCalledTimes(1);
    expect(submitButton().disabled).toBe(true);
    expect(submitButton().textContent).toContain('生成中…');
    expect(cancelButton()).toBeDefined();

    // 連打・キーボードショートカット併用でも 1 回のみ
    await act(async () => {
      submitButton().click();
      controls.startGenerate();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true }));
    });
    expect(mockPrepareInpaintBaseImageBase64).toHaveBeenCalledTimes(1);

    // 準備中に中止
    await act(async () => {
      cancelButton()!.click();
    });

    // 後から非同期変換が完了しても破棄して送信・履歴追加・通知・残高更新しない
    await act(async () => {
      firstPrep.resolve('IMG_B64');
      await firstPrep.promise;
    });

    expect(generator.generating).toBe(false);
    expect(generator.error).toBeNull();
    expect(mockCreateInpaintMaskBase64).not.toHaveBeenCalled();
    expect(mockRequestImages).not.toHaveBeenCalled();
    expect(onImages).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();

    // 中止後は再実行して成功できる
    mockPrepareInpaintBaseImageBase64.mockResolvedValueOnce('IMG_B64_RETRY');
    await act(async () => {
      submitButton().click();
    });
    expect(mockPrepareInpaintBaseImageBase64).toHaveBeenCalledTimes(2);
    expect(mockCreateInpaintMaskBase64).toHaveBeenCalledTimes(1);
    expect(mockRequestImages).toHaveBeenCalledTimes(1);
    expect(onImages).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('準備中にアンマウントしたあとで変換が完了しても送信・履歴追加・成功通知・残高更新をしない', async () => {
    const prep = deferred<string>();
    mockPrepareInpaintBaseImageBase64.mockReturnValueOnce(prep.promise);
    const session = makeInpaintSession();

    await act(async () => {
      root.render(
        <StrictMode>
          <Harness inpaintSession={session} />
        </StrictMode>,
      );
    });

    await act(async () => {
      submitButton().click();
    });
    expect(mockPrepareInpaintBaseImageBase64).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.unmount();
    });

    await act(async () => {
      prep.resolve('IMG_B64_AFTER_UNMOUNT');
      await prep.promise;
    });

    expect(mockCreateInpaintMaskBase64).not.toHaveBeenCalled();
    expect(mockRequestImages).not.toHaveBeenCalled();
    expect(onImages).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it('前処理が非 InpaintImageError で失敗したときは既定の日本語エラーを一度だけ表示し、再実行できる', async () => {
    mockPrepareInpaintBaseImageBase64.mockRejectedValueOnce(new Error('unexpected failure'));
    const session = makeInpaintSession();

    await act(async () => {
      root.render(
        <StrictMode>
          <Harness inpaintSession={session} />
        </StrictMode>,
      );
    });

    await act(async () => {
      submitButton().click();
    });

    expect(generator.generating).toBe(false);
    expect(generator.error).toBe('インペイント用の画像を準備できませんでした');
    expect(show).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledWith('インペイント用の画像を準備できませんでした', 6000);
    expect(mockRequestImages).not.toHaveBeenCalled();

    // 再実行できる
    mockPrepareInpaintBaseImageBase64.mockResolvedValueOnce('IMG_B64_OK');
    await act(async () => {
      submitButton().click();
    });
    expect(mockRequestImages).toHaveBeenCalledTimes(1);
    expect(onImages).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('前処理が InpaintImageError で失敗したときはそのメッセージを一度だけ表示し、再実行できる', async () => {
    mockPrepareInpaintBaseImageBase64.mockRejectedValueOnce(new InpaintImageError('画像を読み込めませんでした'));
    const session = makeInpaintSession();

    await act(async () => {
      root.render(
        <StrictMode>
          <Harness inpaintSession={session} />
        </StrictMode>,
      );
    });

    await act(async () => {
      submitButton().click();
    });

    expect(show).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledWith('画像を読み込めませんでした', 6000);

    mockPrepareInpaintBaseImageBase64.mockResolvedValueOnce('IMG_B64_OK');
    await act(async () => {
      submitButton().click();
    });
    expect(mockRequestImages).toHaveBeenCalledTimes(1);
    expect(onImages).toHaveBeenCalledTimes(1);
  });

  it('インペイント送信時はサイズ・マスク・strength・addOriginalImage を維持し、精密参照とは排他になる', async () => {
    mockPrepareInpaintBaseImageBase64.mockResolvedValueOnce('BASE_IMG_B64');
    const session = makeInpaintSession({
      width: 768,
      height: 512,
      strength: 0.62,
      addOriginalImage: false,
    });
    const ref: PreciseReferenceItem = {
      id: 'ref-1',
      blob: new Blob(['ref'], { type: 'image/png' }),
      previewUrl: 'blob:ref-1',
      name: 'ref.png',
      type: 'character',
      strength: 0.8,
      enabled: true,
    };

    await act(async () => {
      root.render(
        <StrictMode>
          <Harness inpaintSession={session} activeReferences={[ref]} />
        </StrictMode>,
      );
    });

    await act(async () => {
      submitButton().click();
    });

    expect(mockRequestImages).toHaveBeenCalledTimes(1);
    const [, body] = mockRequestImages.mock.calls[0]!;
    expect(body.parameters.width).toBe(768);
    expect(body.parameters.height).toBe(512);
    expect(body.parameters.image).toBe('BASE_IMG_B64');
    expect(body.parameters.mask).toBe('MASK_B64');
    expect(body.parameters.inpaintImg2ImgStrength).toBe(0.62);
    expect(body.parameters.add_original_image).toBe(false);
    expect(body.parameters.director_reference_images).toBeUndefined();
    expect(onImages).toHaveBeenCalledTimes(1);
    expect(onImages.mock.calls[0]![0][0]).toMatchObject({ width: 768, height: 512 });
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });
});
