// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../src/App';
import { DialogProvider } from '../src/components/Dialogs';
import { getKV, listEntries, setKV } from '../src/lib/db';
import { requestImages } from '../src/lib/novelai';

vi.mock('../src/lib/db', () => ({ getKV: vi.fn(), listEntries: vi.fn(), setKV: vi.fn() }));
vi.mock('../src/lib/novelai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/novelai')>()),
  requestImages: vi.fn(),
  // Anlas 残高の取得はこのテストの対象外。実通信をしない。
  fetchSubscription: vi.fn().mockRejectedValue(new Error('fetchSubscription is mocked out')),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let container: HTMLDivElement;
let root: Root;
const dialogMethods = ['showModal', 'close'] as const;
const originalDialogMethods = dialogMethods.map((name) =>
  Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, name),
);

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  for (const name of dialogMethods) {
    Object.defineProperty(HTMLDialogElement.prototype, name, { configurable: true, value: vi.fn() });
  }
  // 初回状態（first-run-complete を保存しない）を再現する
  localStorage.clear();
  sessionStorage.clear();
  vi.mocked(getKV).mockResolvedValue(undefined);
  vi.mocked(setKV).mockResolvedValue(undefined);
  vi.mocked(listEntries).mockResolvedValue([]);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  localStorage.clear();
  sessionStorage.clear();
  window.history.pushState({}, '', '/');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  dialogMethods.forEach((name, i) => {
    const desc = originalDialogMethods[i];
    if (desc) Object.defineProperty(HTMLDialogElement.prototype, name, desc);
  });
});

const flush = async () => {
  for (let i = 0; i < 5; i++) await act(async () => {});
};
const renderApp = async () => {
  await act(async () => {
    root.render(
      <DialogProvider>
        <App onResetAll={() => {}} />
      </DialogProvider>,
    );
  });
  await flush();
};
const findButton = (label: string) =>
  Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);

it('shows the welcome dialog for a fresh user without the tutorial', async () => {
  window.history.pushState({}, '', '/');
  await renderApp();
  expect(container.querySelector('.tutorial-overlay-root')).toBeNull();
  const dialog = container.querySelector('.app-dialog');
  expect(dialog).toBeTruthy();
  expect(dialog?.textContent).toContain('nai-tagdeck へようこそ');
});

it('does not block the tutorial overlay with the welcome dialog on ?tutorial=1', async () => {
  window.history.pushState({}, '', '/?tutorial=1');
  await renderApp();
  expect(container.querySelector('.tutorial-overlay-root')).toBeTruthy();
  expect(container.querySelector('.app-dialog')).toBeNull();
  expect(container.textContent).not.toContain('nai-tagdeck へようこそ');
});

it('does not run a real generation from Ctrl/Meta+Enter during the tutorial, but does after it ends', async () => {
  // トークン保存済み + ベースに ON タグがある実データでも、チュートリアル中は
  // ショートカット経由の実生成（実 API）が走らないことを確認する (#228 P1)。
  sessionStorage.setItem('nai-tagdeck.token', 'test-token');
  vi.mocked(getKV).mockImplementation(async (key) => ({
    workspace: {
      base: { quality: [{ id: 't1', tag: 'masterpiece', enabled: true, weight: 1 }] },
      negative: [],
      characters: [],
    },
    generation: { seed: 11, steps: 19 },
  })[key as 'workspace' | 'generation'] as never);
  window.history.pushState({}, '', '/?tutorial=1');
  await renderApp();
  expect(container.querySelector('.tutorial-overlay-root')).toBeTruthy();
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true }));
  });
  await flush();
  expect(requestImages).not.toHaveBeenCalled();

  const closeButton = findButton('終了');
  expect(closeButton).toBeTruthy();
  await act(async () => closeButton!.click());
  await flush();
  expect(container.querySelector('.tutorial-overlay-root')).toBeNull();
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }));
  });
  await vi.waitFor(() => expect(requestImages).toHaveBeenCalled());
});

it('shows the deferred welcome dialog after the tutorial overlay is closed', async () => {
  window.history.pushState({}, '', '/?tutorial=1');
  await renderApp();
  expect(container.querySelector('.app-dialog')).toBeNull();
  const closeButton = findButton('終了');
  expect(closeButton).toBeTruthy();
  await act(async () => closeButton!.click());
  await flush();
  expect(container.querySelector('.tutorial-overlay-root')).toBeNull();
  const dialog = container.querySelector('.app-dialog');
  expect(dialog).toBeTruthy();
  expect(dialog?.textContent).toContain('nai-tagdeck へようこそ');
});
