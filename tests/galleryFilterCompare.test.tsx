// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DialogProvider } from '../src/components/Dialogs';
import { Gallery } from '../src/components/Gallery';
import type { GeneratedImage } from '../src/hooks/useImages';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
let container: HTMLDivElement;

function makeImage(seed: number, extra: Partial<GeneratedImage> = {}): GeneratedImage {
  return {
    id: `img-${seed}`,
    url: `blob:img-${seed}`,
    blob: new Blob([new Uint8Array([seed])], { type: 'image/png' }),
    seed,
    width: 832,
    height: 1216,
    prompt: `1girl, tag-${seed}`,
    characterPrompts: [],
    createdAt: Date.UTC(2026, 10, 22, 3, 4, seed),
    downloaded: false,
    pinned: false,
    ...extra,
  };
}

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

async function renderGallery(
  images: GeneratedImage[],
  options?: {
    generating?: boolean;
    onRemove?: (id: string) => void;
    onTogglePin?: (id: string) => void;
    onUseSeed?: (seed: number) => void;
    onPickPng?: () => void;
    onReadPng?: (source: { blob: Blob; name: string; fallbackImage?: GeneratedImage }) => void;
  },
) {
  await act(async () => {
    root.render(
      <DialogProvider>
        <Gallery
          images={images}
          generating={options?.generating ?? false}
          pendingSize={{ width: 832, height: 1216 }}
          onRemove={options?.onRemove ?? vi.fn()}
          onClear={vi.fn()}
          onUseSeed={options?.onUseSeed ?? vi.fn()}
          onDownloaded={vi.fn()}
          onTogglePin={options?.onTogglePin ?? vi.fn()}
          onPickPng={options?.onPickPng}
          onReadPng={options?.onReadPng ?? vi.fn()}
        />
      </DialogProvider>,
    );
  });
}

function clickButtonByText(text: string): HTMLButtonElement {
  const btn = [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
  if (!btn) throw new Error(`Button containing "${text}" not found`);
  return btn;
}

describe('Gallery filtering and 2-image comparison', () => {
  let restoreDialog: (() => void) | undefined;

  beforeEach(() => {
    restoreDialog = stubDialog();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    restoreDialog?.();
    vi.restoreAllMocks();
  });

  it('filters images by pinned and undownloaded, toggles uniform grid, and resets from empty state', async () => {
    const images = [
      makeImage(1, { pinned: true, downloaded: true }),
      makeImage(2, { pinned: false, downloaded: false }),
    ];
    await renderGallery(images, { generating: true });

    const thumbs = () => container.querySelector('ul.thumbs');
    expect(thumbs()?.classList.contains('is-uniform')).toBe(false);
    expect(container.querySelectorAll('.thumb-frame')).toHaveLength(2);
    expect(container.querySelector('.thumb.is-pending')).not.toBeNull();

    await act(async () => clickButtonByText('ピン留め1').click());
    expect(thumbs()?.classList.contains('is-uniform')).toBe(true);
    expect(container.querySelectorAll('.thumb-frame')).toHaveLength(1);
    expect(container.querySelector('.thumb.is-pending')).toBeNull();

    await act(async () => clickButtonByText('未DL1').click());
    expect(container.querySelectorAll('.thumb-frame')).toHaveLength(1);
    expect(container.querySelector('.thumb.is-pending')).not.toBeNull();

    // All downloaded -> empty state on undownloaded filter
    await renderGallery([makeImage(1, { pinned: false, downloaded: true })]);
    expect(container.textContent).toContain('未 DL の画像はありません');
    await act(async () => clickButtonByText('すべて表示').click());
    expect(container.querySelectorAll('.thumb-frame')).toHaveLength(1);
  });

  it('keeps ImageViewer open when unpinned under pinned filter', async () => {
    const img1 = makeImage(1, { pinned: true });
    const img2 = makeImage(2, { pinned: false });
    await renderGallery([img1, img2]);

    await act(async () => clickButtonByText('ピン留め1').click());
    await act(async () => {
      (container.querySelector('.thumb-btn') as HTMLButtonElement).click();
    });
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    expect(container.querySelector('dialog.viewer')).not.toBeNull();

    // Unpin img1 externally -> no longer matches pinned filter, but viewer stays open
    await renderGallery([makeImage(1, { pinned: false }), img2]);
    expect(container.querySelector('dialog.viewer')).not.toBeNull();
  });

  it('selects 2 images across filters, opens compare dialog, supports swap/flip/keys, and closes safely on delete', async () => {
    const img1 = makeImage(1, { pinned: true, downloaded: true, prompt: '1girl, smile' });
    const img2 = makeImage(2, { pinned: false, downloaded: false, prompt: '1girl, 1.2::smile::, hat' });
    await renderGallery([img1, img2]);

    const compareToggle = container.querySelector('.gallery-compare-toggle') as HTMLButtonElement;
    expect(compareToggle.disabled).toBe(false);
    await act(async () => compareToggle.click());
    expect(compareToggle.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('ul.thumbs')?.classList.contains('is-uniform')).toBe(true);

    // Filter to pinned and pick A
    await act(async () => clickButtonByText('ピン留め1').click());
    const firstThumbBtn = container.querySelector('.thumb-btn') as HTMLButtonElement;
    await act(async () => firstThumbBtn.click());
    expect(firstThumbBtn.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('.thumb-compare-badge')?.textContent).toBe('A');

    // Switch to undownloaded filter and pick B -> auto-opens compare dialog
    await act(async () => clickButtonByText('未DL1').click());
    const secondThumbBtn = container.querySelector('.thumb-btn') as HTMLButtonElement;
    await act(async () => secondThumbBtn.click());
    await act(async () => {
      await vi.dynamicImportSettled();
    });

    const dialog = container.querySelector('dialog.compare-dialog') as HTMLDialogElement | null;
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain('設定の差分');
    expect(dialog?.textContent).toContain('重み変更');
    expect(dialog?.textContent).toContain('+ Bのみ');

    // Swap A and B
    await act(async () => clickButtonByText('A ⇄ B 入れ替え').click());
    expect(dialog?.textContent).toContain('- Aのみ');

    // Switch to flip mode and use ArrowRight key
    await act(async () => clickButtonByText('A・B 切替').click());
    const flipA = () => [...(dialog?.querySelectorAll('.compare-flip-bar button') ?? [])][0] as HTMLButtonElement;
    const flipB = () => [...(dialog?.querySelectorAll('.compare-flip-bar button') ?? [])][1] as HTMLButtonElement;
    expect(flipA().getAttribute('aria-pressed')).toBe('true');
    await act(async () => {
      dialog?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(flipB().getAttribute('aria-pressed')).toBe('true');

    // Removing one of the compared images safely closes the compare dialog
    await renderGallery([img1]);
    expect(container.querySelector('dialog.compare-dialog')).toBeNull();
    expect((container.querySelector('.gallery-compare-toggle') as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows the thumbnail menu with シードに使う even without reference/inpaint handlers and calls onUseSeed', async () => {
    const onUseSeed = vi.fn();
    await renderGallery([makeImage(424242)], { onUseSeed });

    const moreBtn = container.querySelector<HTMLButtonElement>('.thumb-more');
    expect(moreBtn).not.toBeNull();
    await act(async () => moreBtn!.click());

    const items = [...container.querySelectorAll<HTMLButtonElement>('.thumb-menu [role="menuitem"]')];
    expect(items.map((el) => el.textContent?.trim())).toEqual(['シードに使う']);
    expect(document.activeElement).toBe(items[0]);

    await act(async () => items[0]!.click());
    expect(onUseSeed).toHaveBeenCalledWith(424242);
    expect(container.querySelector('.thumb-menu')).toBeNull();
  });

  it('toggles A selection off, resets selection when exiting compare mode, and drops invalid pair on deletion while keeping compare mode if 2+ images remain', async () => {
    const img1 = makeImage(1);
    const img2 = makeImage(2);
    const img3 = makeImage(3);
    await renderGallery([img1, img2, img3]);

    const compareToggle = () => container.querySelector('.gallery-compare-toggle') as HTMLButtonElement;
    const thumbBtns = () => [...container.querySelectorAll<HTMLButtonElement>('.thumb-btn')];

    await act(async () => compareToggle().click());
    expect(container.querySelector('.gallery-compare-bar')?.textContent).toContain('0/2 枚選択中');

    // Select A, then toggle A off
    await act(async () => thumbBtns()[0]!.click());
    expect(container.querySelector('.thumb-compare-badge')?.textContent).toBe('A');
    expect(container.querySelector('.gallery-compare-bar')?.textContent).toContain('1/2 枚選択中');

    await act(async () => thumbBtns()[0]!.click());
    expect(container.querySelector('.thumb-compare-badge')).toBeNull();
    expect(container.querySelector('.gallery-compare-bar')?.textContent).toContain('0/2 枚選択中');

    // Select A and B -> compare dialog opens
    await act(async () => thumbBtns()[0]!.click());
    await act(async () => thumbBtns()[1]!.click());
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    expect(container.querySelector('dialog.compare-dialog')).not.toBeNull();

    // Remove B while 2 images (img1, img3) still remain -> dialog closes, compare mode stays on, img1 remains A
    await renderGallery([img1, img3]);
    expect(container.querySelector('dialog.compare-dialog')).toBeNull();
    expect(compareToggle().getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('.gallery-compare-bar')?.textContent).toContain('1/2 枚選択中');
    expect(container.querySelector('.thumb-compare-badge')?.textContent).toBe('A');

    // Exit compare mode via bar button -> resets mode and selection
    await act(async () => clickButtonByText('終了').click());
    expect(compareToggle().getAttribute('aria-pressed')).toBe('false');
    expect(container.querySelector('.gallery-compare-bar')).toBeNull();

    await act(async () => compareToggle().click());
    expect(container.querySelector('.gallery-compare-bar')?.textContent).toContain('0/2 枚選択中');
  });

  it('ends compare mode and clears selection when history drops below 2 images', async () => {
    const img1 = makeImage(1);
    const img2 = makeImage(2);
    const img3 = makeImage(3);
    await renderGallery([img1, img2]);

    await act(async () => (container.querySelector('.gallery-compare-toggle') as HTMLButtonElement).click());
    await act(async () => (container.querySelector('.thumb-btn') as HTMLButtonElement).click());
    expect(container.querySelector('.gallery-compare-bar')?.textContent).toContain('1/2 枚選択中');

    // Drop to 1 image -> compare mode exits and selection resets
    await renderGallery([img1]);
    expect(container.querySelector('.gallery-compare-bar')).toBeNull();

    // Re-add a second image -> stale selection does not return
    await renderGallery([img1, img3]);
    const compareToggle = container.querySelector('.gallery-compare-toggle') as HTMLButtonElement;
    expect(compareToggle.getAttribute('aria-pressed')).toBe('false');
    await act(async () => compareToggle.click());
    expect(container.querySelector('.gallery-compare-bar')?.textContent).toContain('0/2 枚選択中');
  });

  it('closes compare dialog and exits compare mode when starting PNG import from compare dialog', async () => {
    const img1 = makeImage(1);
    const img2 = makeImage(2);
    const onPickPng = vi.fn();
    const onReadPng = vi.fn();
    await renderGallery([img1, img2], { onPickPng, onReadPng });

    await act(async () => (container.querySelector('.gallery-compare-toggle') as HTMLButtonElement).click());
    const thumbBtns = [...container.querySelectorAll<HTMLButtonElement>('.thumb-btn')];
    await act(async () => thumbBtns[0]!.click());
    await act(async () => thumbBtns[1]!.click());
    await act(async () => {
      await vi.dynamicImportSettled();
    });

    const dialog = container.querySelector('dialog.compare-dialog');
    expect(dialog).not.toBeNull();
    const importBtn = dialog?.querySelector<HTMLButtonElement>(
      'button[aria-label="画像 A のプロンプトを読み込む"]',
    );
    expect(importBtn).not.toBeNull();
    await act(async () => importBtn!.click());

    expect(onReadPng).toHaveBeenCalledTimes(1);
    expect(container.querySelector('dialog.compare-dialog')).toBeNull();
    expect(container.querySelector('.gallery-compare-bar')).toBeNull();
    expect((container.querySelector('.gallery-compare-toggle') as HTMLButtonElement).getAttribute('aria-pressed')).toBe('false');
  });

  it('closes thumbnail menu on outside pointerdown and restores focus on Escape', async () => {
    await renderGallery([makeImage(123)]);

    const moreBtn = container.querySelector<HTMLButtonElement>('.thumb-more')!;
    await act(async () => moreBtn.click());
    expect(container.querySelector('.thumb-menu')).not.toBeNull();

    // Outside click closes menu
    await act(async () => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(container.querySelector('.thumb-menu')).toBeNull();

    // Reopen and press Escape -> closes menu and focuses trigger button
    await act(async () => moreBtn.click());
    expect(container.querySelector('.thumb-menu')).not.toBeNull();
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.querySelector('.thumb-menu')).toBeNull();
    expect(document.activeElement).toBe(moreBtn);
  });
});
