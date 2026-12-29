// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { unzipSync } from 'fflate';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DialogProvider } from '../src/components/Dialogs';
import { Gallery } from '../src/components/Gallery';
import { imageFileName } from '../src/components/ImageViewer';
import type { GeneratedImage } from '../src/hooks/useImages';
import { useTutorialOverlay } from '../src/hooks/useTutorialOverlay';
import { getSampleIllustrationSrc } from '../src/tutorial/SampleIllustration';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root;
let container: HTMLDivElement;

function image(seed: number, options?: { downloaded?: boolean; pinned?: boolean }): GeneratedImage {
  const bytes = new Uint8Array([seed, seed + 1, seed + 2, seed + 3]);
  return {
    id: `img-${seed}`,
    url: `blob:full-${seed}`,
    blob: new Blob([bytes], { type: 'image/png' }),
    seed,
    width: 64,
    height: 64,
    prompt: `prompt-${seed}`,
    characterPrompts: [],
    createdAt: Date.UTC(2026, 10, 22, 3, 4, seed),
    downloaded: options?.downloaded ?? false,
    pinned: options?.pinned ?? false,
  };
}

function zipButton(): HTMLButtonElement {
  const found = container.querySelector('.gallery-zip-btn');
  if (!found) throw new Error('zip button not found');
  return found as HTMLButtonElement;
}

async function renderGallery(images: GeneratedImage[], props?: { onDownloaded?: (id: string) => void; onTogglePin?: (id: string) => void }) {
  await act(async () => {
    root.render(
      <DialogProvider>
        <Gallery
          images={images}
          generating={false}
          pendingSize={{ width: 64, height: 64 }}
          onRemove={vi.fn()}
          onClear={vi.fn()}
          onUseSeed={vi.fn()}
          onDownloaded={props?.onDownloaded ?? vi.fn()}
          onTogglePin={props?.onTogglePin ?? vi.fn()}
          onReadPng={vi.fn()}
        />
      </DialogProvider>,
    );
  });
}

const stubDialog = () => {
  const prototype = HTMLDialogElement.prototype;
  const originals = ['showModal', 'close'].map((name) => [name, Object.getOwnPropertyDescriptor(prototype, name)] as const);
  Object.defineProperties(prototype, {
    showModal: { configurable: true, value: function (this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value: function (this: HTMLDialogElement) { this.open = false; } },
  });
  return () => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(prototype, name, descriptor);
      else Reflect.deleteProperty(prototype, name);
    }
  };
};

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

function captureDownloads(): { name: string; blob: Blob }[] {
  const saved: { name: string; blob: Blob }[] = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
    if (obj instanceof Blob) saved.push({ name: '', blob: obj });
    return `blob:download-${saved.length}`;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    const last = saved.at(-1);
    if (last) last.name = this.download;
  });
  return saved;
}

it('downloads only pinned images in a zip without confirmation dialog and marks them downloaded', async () => {
  const images = [
    image(3, { pinned: true }),
    image(2, { pinned: false }),
    image(1, { pinned: true, downloaded: true }),
  ];
  const onDownloaded = vi.fn();
  const saved = captureDownloads();
  await renderGallery(images, { onDownloaded });

  expect(zipButton().disabled).toBe(false);
  expect(zipButton().textContent).toContain('ピン留めを ZIP 保存');
  expect(zipButton().textContent).toContain('2');
  expect(container.textContent).not.toContain('すべて ZIP で保存');
  expect(container.textContent).not.toContain('未ダウンロードを ZIP で保存');

  await act(async () => {
    zipButton().click();
  });
  // imageZip は動的 import のため、ZIP 保存が終わるまで待つ
  await vi.waitFor(() => expect(saved).toHaveLength(1), { timeout: 5000 });

  expect(saved).toHaveLength(1);
  expect(container.querySelector('dialog[open]')).toBeNull();
  expect(saved[0]!.name).toMatch(/^nai-tagdeck-pinned-\d{8}-\d{6}\.zip$/);
  const files = unzipSync(new Uint8Array(await saved[0]!.blob.arrayBuffer()));
  const expected = [images[2]!, images[0]!];
  expect(Object.keys(files)).toEqual(expected.map((item) => imageFileName(item)));
  for (const item of expected) {
    expect(files[imageFileName(item)]).toEqual(new Uint8Array(await item.blob.arrayBuffer()));
  }
  expect(onDownloaded.mock.calls.map((call) => call[0])).toEqual(['img-3', 'img-1']);
});

it('does not export a zip after its pinned images are removed', async () => {
  const pending = image(3, { pinned: true });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const read = pending.blob.arrayBuffer.bind(pending.blob);
  pending.blob.arrayBuffer = () => gate.then(() => read());
  const onDownloaded = vi.fn();
  const saved = captureDownloads();
  await renderGallery([pending], { onDownloaded });
  act(() => {
    zipButton().click();
  });
  await renderGallery([], { onDownloaded });
  release();
  await act(async () => {
    await gate;
  });
  expect(saved).toHaveLength(0);
  expect(onDownloaded).not.toHaveBeenCalled();
});

it('ignores repeated clicks while a zip export is already in progress', async () => {
  const pinned = image(5, { pinned: true });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const read = pinned.blob.arrayBuffer.bind(pinned.blob);
  pinned.blob.arrayBuffer = () => gate.then(() => read());
  const onDownloaded = vi.fn();
  const saved = captureDownloads();
  await renderGallery([pinned], { onDownloaded });

  await act(async () => {
    zipButton().click();
    zipButton().click();
  });
  expect(zipButton().getAttribute('aria-busy')).toBe('true');

  await act(async () => {
    release();
    await gate;
    await vi.waitFor(() => expect(saved).toHaveLength(1), { timeout: 5000 });
  });
  expect(saved).toHaveLength(1);
  expect(onDownloaded).toHaveBeenCalledTimes(1);
  expect(onDownloaded).toHaveBeenCalledWith('img-5');
});

it('does not download or mark images downloaded when unmounted during blob read', async () => {
  const pending = image(6, { pinned: true });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const read = pending.blob.arrayBuffer.bind(pending.blob);
  pending.blob.arrayBuffer = () => gate.then(() => read());
  const onDownloaded = vi.fn();
  const saved = captureDownloads();
  await renderGallery([pending], { onDownloaded });

  act(() => {
    zipButton().click();
  });
  await act(async () => {
    root.unmount();
  });
  // Prepare a fresh root so afterEach can unmount cleanly
  root = createRoot(container);

  release();
  await act(async () => {
    await gate;
  });
  expect(saved).toHaveLength(0);
  expect(onDownloaded).not.toHaveBeenCalled();
});

it('shows an error banner when zip creation fails and allows retrying successfully', async () => {
  const pinned = image(7, { pinned: true });
  const unpinned = image(8, { pinned: false });
  const originalRead = pinned.blob.arrayBuffer.bind(pinned.blob);
  pinned.blob.arrayBuffer = vi
    .fn()
    .mockRejectedValueOnce(new Error('read failed'))
    .mockImplementationOnce(() => originalRead());
  const onDownloaded = vi.fn();
  const saved = captureDownloads();
  await renderGallery([pinned, unpinned], { onDownloaded });

  await act(async () => {
    zipButton().click();
  });
  await vi.waitFor(() => expect(container.querySelector('.error-banner')?.textContent).toBe('ZIP の作成に失敗しました'));
  expect(saved).toHaveLength(0);
  expect(onDownloaded).not.toHaveBeenCalled();
  expect(zipButton().getAttribute('aria-busy')).toBe('false');

  await act(async () => {
    zipButton().click();
  });
  await vi.waitFor(() => expect(saved).toHaveLength(1), { timeout: 5000 });
  expect(container.querySelector('.error-banner')).toBeNull();
  expect(onDownloaded.mock.calls.map((call) => call[0])).toEqual(['img-7']);
});

it('does not show a stale error when a pinned image is removed before blob read rejects', async () => {
  const pending = image(9, { pinned: true });
  let rejectRead!: (err: Error) => void;
  const gate = new Promise<ArrayBuffer>((_, reject) => {
    rejectRead = reject;
  });
  pending.blob.arrayBuffer = () => gate;
  const onDownloaded = vi.fn();
  const saved = captureDownloads();
  await renderGallery([pending], { onDownloaded });

  act(() => {
    zipButton().click();
  });
  await renderGallery([], { onDownloaded });
  await act(async () => {
    rejectRead(new Error('removed'));
    await gate.catch(() => {});
  });
  expect(container.querySelector('.error-banner')).toBeNull();
  expect(saved).toHaveLength(0);
  expect(onDownloaded).not.toHaveBeenCalled();
});


it('disables pinned zip action when nothing is pinned, renders visual retention meter with byte limit and tab-close warning, and toggles pin', async () => {
  const onTogglePin = vi.fn();
  await renderGallery([], { onTogglePin });
  expect(zipButton().disabled).toBe(true);
  expect(container.querySelector('.gallery-meter')).not.toBeNull();
  expect(container.textContent).not.toContain('画像はこのタブのメモリにだけあり');
  expect(container.textContent).toContain('タブを閉じると消去');
  expect(container.textContent).toContain('0/30枚');
  expect(container.textContent).toContain('0/80MB');
  expect(container.querySelector('.gallery-meter-help summary')).not.toBeNull();

  const only = image(4, { downloaded: true, pinned: false });
  await renderGallery([only], { onTogglePin });
  expect(zipButton().disabled).toBe(true);
  expect(container.querySelector('.gallery-meter-seg.is-saved')).not.toBeNull();

  const pin = container.querySelector('.thumb-pin') as HTMLButtonElement;
  expect(pin.getAttribute('aria-label')).toBe('生成画像 1をピン留め');
  expect(pin.getAttribute('aria-pressed')).toBe('false');
  await act(async () => {
    pin.click();
  });
  expect(onTogglePin).toHaveBeenCalledWith('img-4');
});

it('shows a dashed empty area instead of the PNG import zone when there are no images', async () => {
  await renderGallery([]);
  expect(container.querySelector('.gallery-empty')?.textContent).toBe('生成した画像はここに表示されます');
  expect(container.querySelector('.png-drop-zone')).toBeNull();
  expect(container.querySelector('.thumbs')).toBeNull();
  expect([...container.querySelectorAll('button')].some((b) => b.textContent === 'PNGから読み込む')).toBe(false);

  await renderGallery([image(1)]);
  expect(container.querySelector('.gallery-empty')).toBeNull();
  expect(container.querySelector('.thumbs')).not.toBeNull();
});

it('shows the disabled reason for the zip and clear buttons', async () => {
  const clearButton = () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === 'すべて削除') as HTMLButtonElement;

  await renderGallery([]);
  expect(container.querySelector('.gallery-actions-hint')?.textContent).toBe('画像がまだありません');
  expect(zipButton().disabled).toBe(true);
  expect(clearButton().disabled).toBe(true);

  await renderGallery([image(1)]);
  expect(container.querySelector('.gallery-actions-hint')).toBeNull();
  expect(zipButton().disabled).toBe(true);
  expect(clearButton().disabled).toBe(false);

  await renderGallery([image(1, { pinned: true })]);
  expect(container.querySelector('.gallery-actions-hint')).toBeNull();
  expect(zipButton().disabled).toBe(false);
});

it('stores actual bundled WebP bytes in the zip for tutorial initial and generated pinned images', async () => {
  const dayBytes = new Uint8Array(readFileSync(resolve('src/tutorial/assets/sample-day.webp')));
  const sunsetBytes = new Uint8Array(readFileSync(resolve('src/tutorial/assets/sample-sunset.webp')));
  const hatBytes = new Uint8Array(readFileSync(resolve('src/tutorial/assets/sample-sunset-hat.webp')));
  const strongBytes = new Uint8Array(readFileSync(resolve('src/tutorial/assets/sample-sunset-strong.webp')));

  const urlToBytes = new Map<string, Uint8Array>([
    [getSampleIllustrationSrc({ sunset: false, hat: false }), dayBytes],
    [getSampleIllustrationSrc({ sunset: true, sunsetWeight: 1, hat: false }), sunsetBytes],
    [getSampleIllustrationSrc({ sunset: true, sunsetWeight: 1, hat: true }), hatBytes],
    [getSampleIllustrationSrc({ sunset: true, sunsetWeight: 1.2, hat: false }), strongBytes],
  ]);

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const bytes = urlToBytes.get(url);
    if (!bytes) return new Response('not found', { status: 404 });
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: { 'Content-Type': 'image/webp' },
    });
  });

  const saved = captureDownloads();
  let api!: ReturnType<typeof useTutorialOverlay>;

  function TutorialGalleryHarness() {
    api = useTutorialOverlay(() => {});
    return (
      <DialogProvider>
        <Gallery
          images={api.sandbox.images}
          generating={api.sandbox.generating}
          pendingSize={{ width: 832, height: 1216 }}
          onRemove={api.sandbox.removeImage}
          onClear={api.sandbox.clearImages}
          onUseSeed={api.sandbox.applySeed}
          onDownloaded={api.sandbox.markDownloaded}
          onTogglePin={api.sandbox.togglePinned}
          onReadPng={vi.fn()}
        />
      </DialogProvider>
    );
  }

  await act(async () => {
    root.render(<TutorialGalleryHarness />);
  });
  await act(async () => {
    api.start();
  });
  await vi.waitFor(() => expect(api.status).toBe('ready'));
  expect(api.sandbox.images).toHaveLength(1);

  // 夕焼けタグを追加して練習生成を 1 回行う
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2026, 11, 29, 8, 0, 10));
  await act(async () => {
    api.sandbox.dispatch({
      type: 'add',
      target: 'base',
      category: 'background',
      tag: 'sunset',
      weight: 1,
    });
  });
  await act(async () => {
    api.sandbox.simulateGenerate();
  });
  vi.useRealTimers();
  expect(api.sandbox.images).toHaveLength(2);

  // 後からタグを変更（重みを 1.2 に上げる）しても、作成済みの画像は変化しない
  await act(async () => {
    const sunsetTag = api.sandbox.workspace.base.background.find((t) => t.tag === 'sunset');
    if (sunsetTag) {
      api.sandbox.dispatch({
        type: 'setWeight',
        target: 'base',
        category: 'background',
        id: sunsetTag.id,
        weight: 1.2,
      });
    }
  });

  // 初期サンプルと生成結果を両方ピン留めして ZIP 保存
  const [generatedImg, initialImg] = api.sandbox.images;
  await act(async () => {
    api.sandbox.togglePinned(initialImg!.id);
    api.sandbox.togglePinned(generatedImg!.id);
  });
  await act(async () => {
    zipButton().click();
  });
  await vi.waitFor(() => expect(saved).toHaveLength(1), { timeout: 5000 });

  const files = unzipSync(new Uint8Array(await saved[0]!.blob.arrayBuffer()));
  const expectedOrder = [initialImg!, generatedImg!];
  const expectedNames = expectedOrder.map((img) => imageFileName(img));
  expect(expectedNames.every((name) => name.endsWith('.webp'))).toBe(true);
  expect(Object.keys(files)).toEqual(expectedNames);
  expect(Buffer.from(files[expectedNames[0]!]!).equals(Buffer.from(dayBytes))).toBe(true);
  // 初期ワークスペースでは character 1 の hat が ON のため、sunset 追加後の生成画像は sample-sunset-hat.webp になる
  expect(Buffer.from(files[expectedNames[1]!]!).equals(Buffer.from(hatBytes))).toBe(true);
  expect(api.sandbox.images.every((img) => img.downloaded)).toBe(true);
});
