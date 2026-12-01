// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImageViewer } from '../src/components/ImageViewer';
import type { GeneratedImage } from '../src/hooks/useImages';
import {
  PROMPT_TOKEN_ESTIMATE_NOTE,
  PROMPT_TOKEN_LIMIT_GUIDE,
  PROMPT_TOKEN_WARN_THRESHOLD,
  formatPromptMetrics,
  measurePrompt,
} from '../src/lib/prompt';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let container: HTMLDivElement;
let root: Root;

const stubDialog = () => {
  const prototype = HTMLDialogElement.prototype;
  const originals = ['showModal', 'close'].map((name) => [name, Object.getOwnPropertyDescriptor(prototype, name)] as const);
  Object.defineProperties(prototype, {
    showModal: { configurable: true, value: function (this: HTMLDialogElement) { this.open = true; } },
    close: {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = false;
        this.dispatchEvent(new Event('close'));
      },
    },
  });
  return () => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(prototype, name, descriptor);
      else Reflect.deleteProperty(prototype, name);
    }
  };
};

function image(extra: Partial<GeneratedImage> = {}): GeneratedImage {
  return {
    id: 'img-1',
    url: 'blob:test',
    blob: new Blob([], { type: 'image/png' }),
    seed: 123,
    width: 832,
    height: 1216,
    prompt: '1girl',
    characterPrompts: ['wolf'],
    createdAt: 1_700_000_000_000,
    downloaded: false,
    pinned: false,
    ...extra,
  };
}

interface RenderOptions {
  index?: number;
  total?: number;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  onClose?: () => void;
  onUseSeed?: (seed: number) => void;
  onOpenDisclaimer?: () => void;
  nsfwCheckEnabled?: boolean;
}

async function renderViewer(value: GeneratedImage, opts: RenderOptions = {}) {
  const onUseSeed = opts.onUseSeed ?? vi.fn();
  await act(async () => {
    root.render(
      <ImageViewer
        image={value}
        index={opts.index}
        total={opts.total}
        hasPrev={opts.hasPrev ?? false}
        hasNext={opts.hasNext ?? false}
        onPrev={opts.onPrev ?? (() => {})}
        onNext={opts.onNext ?? (() => {})}
        onClose={opts.onClose ?? (() => {})}
        onRemove={() => {}}
        onUseSeed={onUseSeed}
        onDownload={() => {}}
        onTogglePin={() => {}}
        onOpenDisclaimer={opts.onOpenDisclaimer}
        nsfwCheckEnabled={opts.nsfwCheckEnabled ?? true}
      />,
    );
  });
  return onUseSeed;
}

async function openMoreMenu() {
  const moreBtn = container.querySelector<HTMLButtonElement>('button[aria-label="その他の操作"]');
  if (!moreBtn) throw new Error('more button not found');
  await act(async () => {
    moreBtn.click();
  });
}

async function openDetailsPopover() {
  await openMoreMenu();
  const detailBtn = [...container.querySelectorAll<HTMLButtonElement>('.viewer-menu-item')].find((b) =>
    b.textContent?.includes('詳細'),
  );
  if (!detailBtn) throw new Error('detail menu button not found');
  await act(async () => {
    detailBtn.click();
  });
}

describe('ImageViewer overlay UI, prompts and parameters', () => {
  let restore: (() => void) | undefined;

  beforeEach(() => {
    restore = stubDialog();
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    restore?.();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows sent parameters and copies each prompt inside the detail popover', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    await renderViewer(
      image({
        negativePrompt: 'lowres',
        characterDetails: [
          { prompt: 'wolf', negative: 'alias', center: { x: 0.2, y: 0.8 } },
          { prompt: 'cat', negative: '' },
        ],
        characterPrompts: ['wolf', 'cat'],
        params: {
          mode: 'furry',
          steps: 28,
          scale: 5.6,
          sampler: 'k_euler',
          noiseSchedule: 'exponential',
          cfgRescale: 0.23,
          dynamicThresholding: true,
        },
      }),
      { index: 0, total: 4 },
    );

    // 初期状態ではミニバーのみ表示され、詳細ポップオーバーは閉じている
    expect(container.querySelector('.viewer-safety-mini')).not.toBeNull();
    expect(container.querySelector('.viewer-detail-popover')).toBeNull();
    expect(container.querySelector('.viewer-meta-index')?.textContent).toBe('1 / 4');

    // 三点リーダーメニューにシード適用ボタンがある
    await openMoreMenu();
    expect(container.querySelector('button[aria-label="このシードを次の生成で使う"]')?.textContent).toContain('次に使う');
    expect(container.querySelector('.viewer-seed-apply svg')).not.toBeNull();

    // 詳細ポップオーバーを開く
    const detailBtn = [...container.querySelectorAll<HTMLButtonElement>('.viewer-menu-item')].find((b) =>
      b.textContent?.includes('詳細'),
    )!;
    await act(async () => {
      detailBtn.click();
    });

    const detail = container.querySelector('.viewer-detail-popover')!;
    expect(detail).not.toBeNull();
    expect(detail.getAttribute('tabindex')).toBe('0');
    const text = detail.textContent ?? '';
    expect(text).toContain('ケモノ');
    expect(text).toContain('28');
    expect(text).toContain('5.6');
    expect(text).toContain('Euler');
    expect(text).toContain('exponential');
    expect(text).toContain('0.23');
    expect(text).toContain('オン');
    expect(text).toContain('位置　横 0.2、縦 0.8');

    const copyButtons = [...container.querySelectorAll<HTMLButtonElement>('.viewer-prompt button')];
    expect(copyButtons.map((b) => b.disabled)).toEqual([false, false, false, false, true, false]);
    expect(copyButtons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'ベースをコピー',
      'キャラ1をコピー',
      'キャラ1のネガティブをコピー',
      'キャラ2をコピー',
      'キャラ2のネガティブをコピー',
      'ネガティブをコピー',
    ]);
    await act(async () => {
      copyButtons[0]!.click();
    });
    expect(writeText).toHaveBeenCalledWith('1girl');
    expect(copyButtons[0]!.textContent).toContain('コピー済み');
    expect(copyButtons[0]!.getAttribute('aria-label')).toBe('ベースをコピー済み');
    const status = container.querySelector<HTMLElement>('.viewer-prompt ~ [role="status"]');
    expect(status?.textContent).toBe('ベースをコピーしました');
    expect(status?.classList.contains('visually-hidden')).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(copyButtons[0]!.textContent).toContain('コピー');
    expect(copyButtons[0]!.textContent).not.toContain('コピー済み');
  });

  it('falls back to character prompt strings and applies the seed from the more menu', async () => {
    const onUseSeed = await renderViewer(image());
    await openMoreMenu();
    const seedButton = container.querySelector<HTMLButtonElement>('.viewer-seed-apply')!;
    await act(async () => seedButton.click());
    expect(onUseSeed).toHaveBeenCalledWith(123);
    expect(seedButton.textContent).toContain('設定済み');
    expect(seedButton.getAttribute('aria-label')).toBe('設定済み');
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(seedButton.textContent).toContain('次に使う');
    expect(seedButton.getAttribute('aria-label')).toBe('このシードを次の生成で使う');

    const detailBtn = [...container.querySelectorAll<HTMLButtonElement>('.viewer-menu-item')].find((b) =>
      b.textContent?.includes('詳細'),
    )!;
    await act(async () => detailBtn.click());
    expect(container.textContent).toContain('キャラ1');
    expect(container.textContent).not.toContain('キャラ1のネガティブ');
    expect(container.textContent).not.toContain('モード');
  });

  it('shows a failed copy on the pressed button and announces it', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    document.execCommand = () => false;
    await renderViewer(image({ negativePrompt: '' }));
    await openDetailsPopover();
    const copyButtons = [...container.querySelectorAll<HTMLButtonElement>('.viewer-prompt button')];
    expect(copyButtons.at(-1)!.disabled).toBe(true);
    await act(async () => {
      copyButtons[0]!.click();
    });
    expect(copyButtons[0]!.textContent).toContain('コピーできませんでした');
    expect(copyButtons[0]!.getAttribute('aria-label')).toBe('ベースをコピーできませんでした');
    expect(copyButtons[0]!.closest('.preview-list')).not.toBeNull();
    const status = container.querySelector<HTMLElement>('.viewer-prompt ~ [role="status"]');
    expect(status?.textContent).toBe('コピーできませんでした');
    expect(status?.classList.contains('visually-hidden')).toBe(true);
    expect(container.querySelector('.viewer-detail-popover')?.getAttribute('tabindex')).toBe('0');
    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(copyButtons[0]!.textContent).not.toContain('コピーできませんでした');
    expect(copyButtons[0]!.getAttribute('aria-label')).toBe('ベースをコピー');
  });

  it('shows a failed copy when the clipboard fallback throws and removes the textarea', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    document.execCommand = () => {
      throw new Error('missing');
    };
    await renderViewer(image());
    await openDetailsPopover();
    const copyButton = container.querySelector<HTMLButtonElement>('.viewer-prompt button')!;
    copyButton.focus();
    await act(async () => copyButton.click());
    expect(container.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(copyButton);
    expect(copyButton.textContent).toContain('コピーできませんでした');
    expect(container.querySelector('.viewer-prompt ~ [role="status"]')?.textContent).toBe('コピーできませんでした');
  });

  it('copies with a textarea inside the dialog and ignores a result for the previous image', async () => {
    let parent: HTMLElement | null = null;
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    document.execCommand = () => {
      parent = document.querySelector('textarea')?.parentElement ?? null;
      return true;
    };
    await renderViewer(image({ id: 'img-a', prompt: 'first' }));
    await openDetailsPopover();
    const firstCopy = container.querySelector<HTMLButtonElement>('.viewer-prompt button')!;
    firstCopy.focus();
    await act(async () => firstCopy.click());
    expect(parent).toBe(container.querySelector('dialog'));
    expect(document.activeElement).toBe(firstCopy);
    expect(firstCopy.textContent).toContain('コピー済み');

    let release: (() => void) | undefined;
    writeText.mockImplementation(() => new Promise<void>((resolve) => { release = resolve; }));
    await renderViewer(image({ id: 'img-b', prompt: 'second' }));
    const secondCopy = container.querySelector<HTMLButtonElement>('.viewer-prompt button')!;
    await act(async () => secondCopy.click());
    expect(secondCopy.textContent).not.toContain('コピー済み');
    await renderViewer(image({ id: 'img-c', prompt: 'third' }));
    await act(async () => release?.());
    const thirdCopy = container.querySelector<HTMLButtonElement>('.viewer-prompt button')!;
    expect(thirdCopy.textContent).not.toContain('コピー済み');
    expect(container.querySelector('.viewer-prompt ~ [role="status"]')?.textContent).toBe('');
  });

  it('shows a token estimate for each prompt and a warning that still allows copy', async () => {
    const long = Array.from({ length: PROMPT_TOKEN_WARN_THRESHOLD }, () => 'a').join(' ');
    await renderViewer(image({
      prompt: long,
      characterPrompts: ['wolf'],
      characterDetails: [{ prompt: 'wolf', negative: '' }],
      negativePrompt: 'lowres',
    }));
    await openDetailsPopover();

    const byTitle = (title: string) => {
      const found = [...container.querySelectorAll<HTMLElement>('.viewer-prompt .preview-item')].find((node) =>
        node.querySelector('dt')?.childNodes[0]?.textContent?.trim() === title,
      );
      if (!found) throw new Error(`missing ${title}`);
      return found;
    };
    const base = byTitle('ベース');
    expect(base.querySelector('output')?.textContent).toBe(long);
    expect(base.querySelector('.preview-metrics')?.textContent).toBe(formatPromptMetrics(measurePrompt(long)));
    expect(base.querySelector('.preview-metrics')?.classList.contains('is-warning')).toBe(true);
    expect(base.querySelector('.hint')?.textContent).toContain(String(PROMPT_TOKEN_LIMIT_GUIDE));
    expect(base.querySelector('button')?.disabled).toBe(false);
    expect(byTitle('キャラ1').querySelector('.preview-metrics')?.textContent).toBe(formatPromptMetrics(measurePrompt('wolf')));
    expect(byTitle('キャラ1のネガティブ').querySelector('.preview-metrics')).toBeNull();
    expect(byTitle('ネガティブ').querySelector('.preview-metrics')?.classList.contains('is-warning')).toBe(false);
    expect(container.querySelector('.viewer-prompt')?.textContent).toContain(PROMPT_TOKEN_ESTIMATE_NOTE);

    await renderViewer(image({
      prompt: 'solo',
      characterPrompts: [long],
      characterDetails: [{ prompt: long, negative: long }],
      negativePrompt: long,
    }));
    const row = (title: string) => {
      const found = [...container.querySelectorAll<HTMLElement>('.viewer-prompt .preview-item')].find((node) =>
        node.querySelector('dt')?.childNodes[0]?.textContent?.trim() === title,
      );
      if (!found) throw new Error(`missing ${title}`);
      return found;
    };
    expect(row('ベース').querySelector('.preview-metrics')?.classList.contains('is-warning')).toBe(false);
    expect(row('キャラ1').querySelector('.preview-metrics')?.classList.contains('is-warning')).toBe(false);
    expect(row('キャラ1').querySelector('.hint')).toBeNull();
    expect(row('キャラ1のネガティブ').querySelector('.preview-metrics')?.classList.contains('is-warning')).toBe(false);
    expect(row('ネガティブ').querySelector('.preview-metrics')?.classList.contains('is-warning')).toBe(false);
    expect(row('キャラ1').querySelector('button')?.disabled).toBe(false);
  });

  it('places <> navigation buttons on both edges and unifies the close button', async () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const onClose = vi.fn();
    await renderViewer(image(), { hasPrev: true, hasNext: true, onPrev, onNext, onClose });

    // 閉じるボタンは上部左ピルの 1 つに一本化されている
    const closeButtons = container.querySelectorAll<HTMLButtonElement>('button[aria-label="閉じる"]');
    expect(closeButtons).toHaveLength(1);
    expect(closeButtons[0]!.classList.contains('viewer-close-btn')).toBe(true);

    // 両端ナビゲーションボタンが配置され、クリックで前後移動できる
    const navButtons = container.querySelectorAll<HTMLButtonElement>('.viewer-nav-layer .viewer-nav-btn');
    expect(navButtons).toHaveLength(2);
    await act(async () => navButtons[0]!.click());
    await act(async () => navButtons[1]!.click());
    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);

    // ×ボタンで閉じる
    await act(async () => closeButtons[0]!.click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('supports zooming down to 50%, zooming in, and resetting to 100%', async () => {
    await renderViewer(image());
    const zoomOut = container.querySelector<HTMLButtonElement>('button[aria-label="縮小"]')!;
    const zoomReset = container.querySelector<HTMLButtonElement>('button[aria-label="拡大率を 100% に戻す"]')!;
    const zoomIn = container.querySelector<HTMLButtonElement>('button[aria-label="拡大"]')!;

    expect(zoomReset.textContent).toBe('100%');
    expect(zoomOut.disabled).toBe(false);

    // 縮小を連打すると 50% で下限に達して disabled になる
    for (let i = 0; i < 6; i++) {
      await act(async () => zoomOut.click());
    }
    expect(zoomReset.textContent).toBe('50%');
    expect(zoomOut.disabled).toBe(true);

    // 100% ボタンでリセット
    await act(async () => zoomReset.click());
    expect(zoomReset.textContent).toBe('100%');
    expect(zoomOut.disabled).toBe(false);

    // 拡大
    await act(async () => zoomIn.click());
    expect(zoomReset.textContent).toBe('125%');

    // ピン留め等で同じ画像のオブジェクト参照が差し替わってもズーム表示がリセットされない
    await renderViewer(image({ pinned: true, downloaded: true }));
    expect(zoomReset.textContent).toBe('125%');
  });

  it('expands the safety mini bar on tap and opens the disclaimer from the link', async () => {
    const onOpenDisclaimer = vi.fn();
    const onClose = vi.fn();
    await renderViewer(image(), { onOpenDisclaimer, onClose });

    const miniBtn = container.querySelector<HTMLButtonElement>('.viewer-safety-mini')!;
    expect(miniBtn).not.toBeNull();
    expect(container.querySelector('.viewer-safety-card')).toBeNull();

    await act(async () => miniBtn.click());
    expect(container.querySelector('.viewer-safety-card')).not.toBeNull();
    expect(container.textContent).toContain('※ 数値は参考値です');

    const link = container.querySelector<HTMLButtonElement>('.viewer-safety-link')!;
    expect(link.textContent).toBe('詳細はこちら');
    await act(async () => link.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpenDisclaimer).toHaveBeenCalledTimes(1);
  });

  it('restores overlay visibility when keyboard focus enters a hidden overlay control', async () => {
    await renderViewer(image());
    const stage = container.querySelector<HTMLElement>('.viewer-stage')!;
    const shell = container.querySelector<HTMLElement>('.viewer-shell')!;
    expect(shell.classList.contains('is-ui-hidden')).toBe(false);

    // ステージ中央シングルタップで UI を隠す
    await act(async () => {
      stage.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 100, clientY: 100, button: 0, bubbles: true }));
      stage.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 100, clientY: 100, button: 0, bubbles: true }));
    });
    expect(shell.classList.contains('is-ui-hidden')).toBe(true);

    // キーボードフォーカスがオーバーレイに入ると自動で再表示される
    const closeBtn = container.querySelector<HTMLButtonElement>('.viewer-close-btn')!;
    await act(async () => {
      closeBtn.focus();
    });
    expect(shell.classList.contains('is-ui-hidden')).toBe(false);
  });

  const swipeStage = async (
    stage: HTMLElement,
    from: { x: number; y: number },
    to: { x: number; y: number },
    endType: 'pointerup' | 'pointercancel' = 'pointerup',
  ) => {
    await act(async () => {
      stage.dispatchEvent(
        new PointerEvent('pointerdown', { pointerId: 1, clientX: from.x, clientY: from.y, button: 0, bubbles: true }),
      );
      stage.dispatchEvent(
        new PointerEvent('pointermove', { pointerId: 1, clientX: to.x, clientY: to.y, button: 0, bubbles: true }),
      );
      stage.dispatchEvent(
        new PointerEvent(endType, { pointerId: 1, clientX: to.x, clientY: to.y, button: 0, bubbles: true }),
      );
    });
  };

  it('switches images by horizontal swipe only when zoom scale is 100%', async () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    await renderViewer(image(), { hasPrev: true, hasNext: true, onPrev, onNext });

    const stage = container.querySelector<HTMLElement>('.viewer-stage')!;
    const img = container.querySelector<HTMLImageElement>('.viewer-img')!;
    const shell = container.querySelector<HTMLElement>('.viewer-shell')!;
    Object.defineProperty(stage, 'clientWidth', { configurable: true, value: 400 });
    Object.defineProperty(stage, 'clientHeight', { configurable: true, value: 600 });

    // 100% 表示時: 左スワイプで次（古い画像）、右スワイプで前（新しい画像）へ切り替わる
    await swipeStage(stage, { x: 240, y: 200 }, { x: 140, y: 205 });
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onPrev).toHaveBeenCalledTimes(0);
    expect(img.style.transform).toBe('translate(0px, 0px) scale(1)');
    expect(shell.classList.contains('is-ui-hidden')).toBe(false);

    await swipeStage(stage, { x: 140, y: 200 }, { x: 240, y: 195 });
    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);

    // しきい値未満の短いドラッグ・縦方向優勢・pointercancel では切り替わらない
    await swipeStage(stage, { x: 200, y: 200 }, { x: 170, y: 200 });
    await swipeStage(stage, { x: 200, y: 200 }, { x: 130, y: 280 });
    await swipeStage(stage, { x: 240, y: 200 }, { x: 140, y: 200 }, 'pointercancel');
    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);

    // 拡大時（125%）: 横ドラッグでパンし、画像は切り替わらない
    const zoomIn = container.querySelector<HTMLButtonElement>('button[aria-label="拡大"]')!;
    const zoomOut = container.querySelector<HTMLButtonElement>('button[aria-label="縮小"]')!;
    const zoomReset = container.querySelector<HTMLButtonElement>('button[aria-label="拡大率を 100% に戻す"]')!;
    await act(async () => zoomIn.click());
    expect(zoomReset.textContent).toBe('125%');

    await swipeStage(stage, { x: 240, y: 200 }, { x: 140, y: 200 });
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(img.style.transform).not.toBe('translate(0px, 0px) scale(1.25)');

    // 縮小時（80%）: 横ドラッグでパンし、画像は切り替わらない
    await act(async () => zoomReset.click());
    await act(async () => zoomOut.click());
    expect(zoomReset.textContent).toBe('80%');

    await swipeStage(stage, { x: 140, y: 200 }, { x: 240, y: 200 });
    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(img.style.transform).not.toBe('translate(0px, 0px) scale(0.8)');

    // 100% に戻すと再び左右スワイプで切り替わる
    await act(async () => zoomReset.click());
    expect(zoomReset.textContent).toBe('100%');
    await swipeStage(stage, { x: 240, y: 200 }, { x: 140, y: 200 });
    expect(onNext).toHaveBeenCalledTimes(2);
  });

  it('does not navigate past boundaries or after a multi-touch gesture at 100%', async () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    await renderViewer(image(), { hasPrev: false, hasNext: false, onPrev, onNext });
    const stage = container.querySelector<HTMLElement>('.viewer-stage')!;

    // 端では前後どちらにも移動しない
    await swipeStage(stage, { x: 240, y: 200 }, { x: 140, y: 200 });
    await swipeStage(stage, { x: 140, y: 200 }, { x: 240, y: 200 });
    expect(onPrev).not.toHaveBeenCalled();
    expect(onNext).not.toHaveBeenCalled();

    // マルチタッチ後は 100% でもスワイプ切替しない
    await renderViewer(image(), { hasPrev: true, hasNext: true, onPrev, onNext });
    await act(async () => {
      stage.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 200, clientY: 200, button: 0, bubbles: true }));
      stage.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 2, clientX: 250, clientY: 200, button: 0, bubbles: true }));
      stage.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 100, clientY: 200, button: 0, bubbles: true }));
      stage.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, clientX: 250, clientY: 200, button: 0, bubbles: true }));
      stage.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 100, clientY: 200, button: 0, bubbles: true }));
    });
    expect(onPrev).not.toHaveBeenCalled();
    expect(onNext).not.toHaveBeenCalled();
  });
});
