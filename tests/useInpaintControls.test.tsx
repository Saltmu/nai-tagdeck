// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeneratedImage } from '../src/hooks/useImages';
import {
  useInpaintControls,
  type InpaintControls,
  type UseInpaintControlsOptions,
} from '../src/hooks/useInpaintControls';
import type { InpaintSession, InpaintSessionStore } from '../src/hooks/useInpaintSession';
import type { ReferenceImageStore } from '../src/hooks/useReferenceImage';
import { emptyMaskHistory } from '../src/lib/inpaint';
import type { PreciseReferenceItem } from '../src/lib/referenceImage';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function makeReferenceItem(id: string): PreciseReferenceItem {
  return {
    id,
    blob: new Blob(['ref'], { type: 'image/png' }),
    previewUrl: `blob:${id}`,
    name: `ref-${id}`,
    type: 'character',
    strength: 1,
    enabled: true,
  };
}

function makeInpaintSession(): InpaintSession {
  return {
    sourceBlob: new Blob(['src'], { type: 'image/png' }),
    sourceUrl: 'blob:src',
    width: 832,
    height: 1216,
    originalWidth: 832,
    originalHeight: 1216,
    resized: false,
    name: 'source',
    maskHistory: emptyMaskHistory(),
    strength: 1,
    addOriginalImage: true,
    brushRadius: 24,
    maskColor: 'red',
    maskOpacity: 0.5,
    enabled: true,
  };
}

function makeImage(): GeneratedImage {
  return {
    id: 'img-1',
    blob: new Blob(['img'], { type: 'image/png' }),
    url: 'blob:img',
    seed: 12345,
    width: 832,
    height: 1216,
    createdAt: Date.now(),
    prompt: '1girl',
    characterPrompts: [],
    downloaded: false,
    pinned: false,
  };
}

function createMocks(options?: {
  activeReferences?: PreciseReferenceItem[];
  activeSession?: InpaintSession | null;
}) {
  const inpaint: InpaintSessionStore = {
    session: options?.activeSession ?? null,
    activeSession: options?.activeSession ?? null,
    open: false,
    loading: false,
    error: null,
    startFromBlob: vi.fn(async () => true),
    startFromFile: vi.fn(async () => true),
    resume: vi.fn(),
    confirm: vi.fn(() => true),
    close: vi.fn(),
    setEnabled: vi.fn(),
    discard: vi.fn(),
    pushStroke: vi.fn(),
    undoMask: vi.fn(),
    redoMask: vi.fn(),
    clearMask: vi.fn(),
    setStrength: vi.fn(),
    setAddOriginalImage: vi.fn(),
    setBrushRadius: vi.fn(),
    setMaskColor: vi.fn(),
    setMaskOpacity: vi.fn(),
    dismissError: vi.fn(),
  };

  const activeItems = options?.activeReferences ?? [];
  const referenceImage: ReferenceImageStore = {
    items: activeItems,
    activeItems,
    loading: false,
    error: null,
    addFromFile: vi.fn(async () => true),
    addFromFiles: vi.fn(async () => 0),
    addFromBlob: vi.fn(async () => true),
    replaceFromFile: vi.fn(async () => true),
    replaceFromBlob: vi.fn(async () => true),
    moveItem: vi.fn(),
    setType: vi.fn(),
    setStrength: vi.fn(),
    setEnabled: vi.fn(),
    disableAll: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn(),
    dismissError: vi.fn(),
  };

  const confirm = vi.fn(async () => true);
  const show = vi.fn();
  const collapseDock = vi.fn();

  return { inpaint, referenceImage, confirm, show, collapseDock };
}

let root: Root;
let controls: InpaintControls;

function Harness(props: UseInpaintControlsOptions) {
  controls = useInpaintControls(props);
  return null;
}

beforeEach(() => {
  root = createRoot(document.createElement('div'));
});

afterEach(async () => {
  await act(async () => root.unmount());
});

describe('useInpaintControls', () => {
  it('確認拒否では参照OFF・読込・再開・有効化・折り畳みを行わない', async () => {
    const mocks = createMocks({ activeReferences: [makeReferenceItem('r1')] });
    mocks.confirm.mockResolvedValue(false);
    await act(async () => root.render(<Harness {...mocks} />));

    await act(async () => {
      controls.onStartInpaintFromImage(makeImage());
    });
    expect(mocks.confirm).toHaveBeenCalledWith(
      'インペイントでは精密参照を使えません。精密参照を一時 OFF にして切り替えますか？',
      { okLabel: '一時 OFF にして開く' },
    );
    expect(mocks.referenceImage.disableAll).not.toHaveBeenCalled();
    expect(mocks.inpaint.startFromBlob).not.toHaveBeenCalled();
    expect(mocks.collapseDock).not.toHaveBeenCalled();

    await act(async () => {
      controls.onStartInpaintFromFile(new File(['x'], 'a.png', { type: 'image/png' }));
      controls.onResumeInpaint();
      controls.onToggleInpaintEnabled(true);
    });
    expect(mocks.referenceImage.disableAll).not.toHaveBeenCalled();
    expect(mocks.inpaint.startFromFile).not.toHaveBeenCalled();
    expect(mocks.inpaint.resume).not.toHaveBeenCalled();
    expect(mocks.inpaint.setEnabled).not.toHaveBeenCalled();
    expect(mocks.collapseDock).not.toHaveBeenCalled();
  });

  it('確認了承後は読込前に disableAll を呼び、読込失敗時は通知のみで折り畳まない', async () => {
    const order: string[] = [];
    const mocks = createMocks({ activeReferences: [makeReferenceItem('r1')] });
    mocks.referenceImage.disableAll = vi.fn(() => {
      order.push('disableAll');
    });
    mocks.inpaint.startFromBlob = vi.fn(async () => {
      order.push('startFromBlob');
      return false;
    });
    await act(async () => root.render(<Harness {...mocks} />));

    await act(async () => {
      controls.onStartInpaintFromImage(makeImage());
    });
    expect(order).toEqual(['disableAll', 'startFromBlob']);
    expect(mocks.collapseDock).not.toHaveBeenCalled();
    expect(mocks.show).toHaveBeenCalledWith('精密参照を一時 OFF にしました');
    expect(mocks.show).toHaveBeenCalledWith('インペイント用の画像を読み込めませんでした');
  });

  it('画像開始では seed 表示名と寸法を渡し、成功時のみ折り畳む', async () => {
    const mocks = createMocks();
    const img = makeImage();
    await act(async () => root.render(<Harness {...mocks} />));

    await act(async () => {
      controls.onStartInpaintFromImage(img);
    });
    expect(mocks.inpaint.startFromBlob).toHaveBeenCalledWith(img.blob, '生成画像（シード 12345）', {
      width: 832,
      height: 1216,
    });
    expect(mocks.collapseDock).toHaveBeenCalledTimes(1);
  });

  it('確定成功時のみ成功通知と折り畳みを行い、破棄確認拒否では保持データを残す', async () => {
    const mocks = createMocks({ activeReferences: [makeReferenceItem('r1')] });
    mocks.inpaint.confirm = vi.fn(() => false);
    await act(async () => root.render(<Harness {...mocks} />));

    act(() => {
      controls.handleConfirmInpaint();
    });
    expect(mocks.referenceImage.disableAll).toHaveBeenCalledTimes(1);
    expect(mocks.collapseDock).not.toHaveBeenCalled();
    expect(mocks.show).not.toHaveBeenCalled();

    mocks.inpaint.confirm = vi.fn(() => true);
    act(() => {
      controls.handleConfirmInpaint();
    });
    expect(mocks.collapseDock).toHaveBeenCalledTimes(1);
    expect(mocks.show).toHaveBeenCalledWith('インペイントを確定しました。「生成する」ボタンから実行できます');

    mocks.confirm.mockResolvedValueOnce(false);
    await act(async () => {
      controls.onDiscardInpaint();
    });
    expect(mocks.inpaint.discard).not.toHaveBeenCalled();
  });

  it('参照の有効件数が増えたときだけ active なインペイントを一時 OFF にし、件数不変の再描画では重複通知しない', async () => {
    const session = makeInpaintSession();
    const base = createMocks({ activeReferences: [], activeSession: session });
    await act(async () => root.render(<Harness {...base} />));
    expect(base.inpaint.setEnabled).not.toHaveBeenCalled();

    const oneRef = {
      ...base,
      referenceImage: { ...base.referenceImage, activeItems: [makeReferenceItem('r1')] },
    };
    await act(async () => root.render(<Harness {...oneRef} />));
    expect(base.inpaint.setEnabled).toHaveBeenCalledTimes(1);
    expect(base.inpaint.setEnabled).toHaveBeenCalledWith(false);
    expect(base.show).toHaveBeenCalledTimes(1);
    expect(base.show).toHaveBeenCalledWith('精密参照を有効にしたため、インペイントを一時 OFF にしました');

    // 件数不変の再描画
    await act(async () => root.render(<Harness {...oneRef} />));
    expect(base.inpaint.setEnabled).toHaveBeenCalledTimes(1);
    expect(base.show).toHaveBeenCalledTimes(1);
  });
});
