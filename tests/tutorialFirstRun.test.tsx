// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../src/App';
import { DialogProvider } from '../src/components/Dialogs';
import { getKV, listEntries, setKV } from '../src/lib/db';
import { requestImages } from '../src/lib/novelai';
import { WORKBENCH_SPLIT_STORAGE_KEY } from '../src/hooks/useWorkbenchSplit';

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
  await vi.waitFor(() => {
    const dialog = container.querySelector('.app-dialog');
    expect(dialog).toBeTruthy();
    expect(dialog?.textContent).toContain('nai-tagdeck へようこそ');
  });
  expect(container.querySelector('.tutorial-overlay-root')).toBeNull();
});

it('does not block the tutorial overlay with the welcome dialog on ?tutorial=1', async () => {
  window.history.pushState({}, '', '/?tutorial=1');
  await renderApp();
  await vi.waitFor(() => {
    expect(container.querySelector('.tutorial-overlay-root')).toBeTruthy();
    expect(container.querySelector('.tutorial-neon-step-num')).toBeTruthy();
  });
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
  await vi.waitFor(() => {
    expect(container.querySelector('.tutorial-overlay-root')).toBeTruthy();
    expect(container.querySelector('.tutorial-neon-step-num')).toBeTruthy();
  });
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true }));
  });
  expect(requestImages).not.toHaveBeenCalled();

  const closeButton = findButton('終了');
  expect(closeButton).toBeTruthy();
  await act(async () => closeButton!.click());
  await vi.waitFor(() => expect(container.querySelector('.tutorial-overlay-root')).toBeNull());
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }));
  });
  await vi.waitFor(() => expect(requestImages).toHaveBeenCalled());
});

it('shows the deferred welcome dialog after the tutorial overlay is closed', async () => {
  window.history.pushState({}, '', '/?tutorial=1');
  await renderApp();
  await vi.waitFor(() => {
    expect(container.querySelector('.tutorial-overlay-root')).toBeTruthy();
    expect(container.querySelector('.tutorial-neon-step-num')).toBeTruthy();
  });
  expect(container.querySelector('.app-dialog')).toBeNull();
  const closeButton = findButton('終了');
  expect(closeButton).toBeTruthy();
  await act(async () => closeButton!.click());
  await vi.waitFor(() => {
    expect(container.querySelector('.tutorial-overlay-root')).toBeNull();
    const dialog = container.querySelector('.app-dialog');
    expect(dialog).toBeTruthy();
    expect(dialog?.textContent).toContain('nai-tagdeck へようこそ');
  });
});

it('isolates undo/redo, settings, generation, and DB writes during tutorial and restores production history after close', async () => {
  sessionStorage.setItem('nai-tagdeck.token', 'prod-secret-token');
  localStorage.setItem('nai-tagdeck.first-run-complete', '1');
  vi.mocked(getKV).mockImplementation(async (key) => ({
    workspace: {
      base: { quality: [{ id: 't1', tag: 'masterpiece', enabled: true, weight: 1 }] },
      negative: [],
      characters: [],
    },
    generation: { seed: 42, steps: 19, size: 'portrait' },
    settings: { weightSyntax: 'numeric', characterNegativePrompt: 'prod-char-neg' },
  })[key as 'workspace' | 'generation' | 'settings'] as never);

  window.history.pushState({}, '', '/');
  await renderApp();

  // 本番でタグを 1 件追加して自動保存を完了させる
  const qualityInput = container.querySelector<HTMLInputElement>('section.category[data-category="quality"] .tag-input input');
  expect(qualityInput).toBeTruthy();
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(qualityInput, 'best quality');
    qualityInput!.dispatchEvent(new Event('input', { bubbles: true }));
    qualityInput!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  await flush();
  await new Promise((r) => setTimeout(r, 350));
  await flush();

  const undoBtnBefore = container.querySelector<HTMLButtonElement>('button[aria-label="元に戻す"]');
  expect(undoBtnBefore?.getAttribute('aria-disabled')).toBe('false');
  expect(Array.from(container.querySelectorAll('section.category[data-category="quality"] .tag-row')).map((el) => el.textContent)).toEqual(
    expect.arrayContaining([expect.stringContaining('best quality')]),
  );

  // 設定タブを開き、操作チュートリアルを開始する
  const settingsBtn = container.querySelector<HTMLButtonElement>('button[aria-label="設定"]');
  expect(settingsBtn).toBeTruthy();
  await act(async () => settingsBtn!.click());
  await flush();

  const startTutorialBtn = await vi.waitFor(() => {
    const el = Array.from(container.querySelectorAll('a, button')).find(
      (node) => node.textContent?.trim() === '操作チュートリアルを開く',
    ) as HTMLElement | undefined;
    expect(el).toBeTruthy();
    return el!;
  });

  const setKVCountBefore = vi.mocked(setKV).mock.calls.length;
  await act(async () => startTutorialBtn!.click());
  await flush();
  await vi.waitFor(() => {
    expect(container.querySelector('.tutorial-overlay-root')).toBeTruthy();
    expect(container.querySelector('.tutorial-neon-step-num')).toBeTruthy();
  });

  // チュートリアル中はヘッダーが inert、Undo/Redo ボタンは無効化される
  expect(container.querySelector('header.app-header')?.hasAttribute('inert')).toBe(true);
  const undoBtnDuring = container.querySelector<HTMLButtonElement>('button[aria-label="元に戻す"]');
  const redoBtnDuring = container.querySelector<HTMLButtonElement>('button[aria-label="やり直す"]');
  expect(undoBtnDuring?.getAttribute('aria-disabled')).toBe('true');
  expect(redoBtnDuring?.getAttribute('aria-disabled')).toBe('true');

  // チュートリアル中の Ctrl/Meta+Z とボタンクリックは本番の Undo を実行しない
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true }));
    undoBtnDuring?.click();
    redoBtnDuring?.click();
  });
  await flush();

  // ドックの「生成」タブと「プロンプト」タブで練習用設定を変更しても DB 書き込みは発生しない
  const genTab = Array.from(container.querySelectorAll<HTMLButtonElement>('.dock-tab')).find(
    (el) => el.textContent?.trim() === '生成',
  );
  await act(async () => genTab?.click());
  await flush();

  const seedInput = container.querySelector<HTMLInputElement>('.generate input[type="number"], .generate input[inputmode="numeric"]');
  expect(seedInput).toBeTruthy();
  const modeButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('.generate .mode-btn'));
  expect(modeButtons.length).toBeGreaterThanOrEqual(2);
  await act(async () => modeButtons[1]!.click());
  await flush();

  const promptTab = Array.from(container.querySelectorAll<HTMLButtonElement>('.dock-tab')).find(
    (el) => el.textContent?.trim() === 'プロンプト',
  );
  await act(async () => promptTab?.click());
  await flush();
  const syntaxSelect = container.querySelector<HTMLSelectElement>('.preview select');
  expect(syntaxSelect?.value).toBe('numeric');
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
    setter.call(syntaxSelect, 'brace');
    syntaxSelect!.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await flush();

  // 参照パネルは練習中無効化されている
  const refTab = Array.from(container.querySelectorAll<HTMLButtonElement>('.dock-tab')).find(
    (el) => el.textContent?.trim().startsWith('参照画像'),
  );
  await act(async () => refTab?.click());
  await flush();
  expect(container.textContent).toContain('チュートリアル中は精密参照・インペイントの操作は無効です');

  // スプリッターのダブルクリックでも本番レイアウト設定（localStorage）を書き換えない
  localStorage.setItem(WORKBENCH_SPLIT_STORAGE_KEY, '0.45');
  const splitter = container.querySelector<HTMLElement>('.workbench-splitter');
  expect(splitter?.getAttribute('aria-disabled')).toBe('true');
  await act(async () => {
    splitter?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  });
  await flush();
  expect(localStorage.getItem(WORKBENCH_SPLIT_STORAGE_KEY)).toBe('0.45');

  // 練習生成しても実 API は呼ばれない
  const generateBtn = container.querySelector<HTMLButtonElement>('.generate-bar .btn-primary');
  await act(async () => generateBtn?.click());
  await flush();
  expect(requestImages).not.toHaveBeenCalled();

  // 練習中の操作で DB 書き込みとトークン変更がゼロであることを確認
  await new Promise((r) => setTimeout(r, 350));
  await flush();
  expect(vi.mocked(setKV).mock.calls.length).toBe(setKVCountBefore);
  expect(sessionStorage.getItem('nai-tagdeck.token')).toBe('prod-secret-token');

  // チュートリアル終了後、本番データ・設定が保たれ、本番の Undo がそのまま使える
  const closeButton = findButton('終了');
  expect(closeButton).toBeTruthy();
  await act(async () => closeButton!.click());
  await flush();

  expect(container.querySelector('.tutorial-overlay-root')).toBeNull();
  expect(container.querySelector('header.app-header')?.hasAttribute('inert')).toBe(false);
  expect(container.querySelector('.seed-lock-value')?.textContent).toBe('42');
  expect(container.querySelector<HTMLSelectElement>('.preview select')?.value).toBe('numeric');
  expect(Array.from(container.querySelectorAll('section.category[data-category="quality"] .tag-row')).map((el) => el.textContent)).toEqual(
    expect.arrayContaining([expect.stringContaining('best quality')]),
  );

  const undoBtnAfter = container.querySelector<HTMLButtonElement>('button[aria-label="元に戻す"]');
  expect(undoBtnAfter?.getAttribute('aria-disabled')).toBe('false');
  await act(async () => undoBtnAfter!.click());
  await flush();
  const qualityRowsAfterUndo = Array.from(container.querySelectorAll('section.category[data-category="quality"] .tag-row')).map((el) => el.textContent ?? '');
  expect(qualityRowsAfterUndo.some((t) => t.includes('best quality'))).toBe(false);
  expect(qualityRowsAfterUndo.some((t) => t.includes('masterpiece'))).toBe(true);
});

it('keeps keyboard Tab focus inside tutorial overlay and target, and inerts non-token settings sections', async () => {
  localStorage.setItem('nai-tagdeck.first-run-complete', '1');
  window.history.pushState({}, '', '/?tutorial=1');
  await renderApp();
  await vi.waitFor(() => {
    expect(container.querySelector('.tutorial-overlay-root')).toBeTruthy();
    expect(container.querySelector('.tutorial-neon-step-num')).toBeTruthy();
  });

  // overview ステップでは Tab がオーバーレイ内だけを循環し、ヘッダーや設定へ抜けない
  const overlay = container.querySelector<HTMLElement>('.tutorial-overlay-root')!;
  const headerSettingsBtn = container.querySelector<HTMLButtonElement>('header button[aria-label="設定"]')!;
  for (let i = 0; i < 8; i++) {
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    });
    expect(overlay.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(headerSettingsBtn);
  }

  // 目次からステップ 6（サイズ選択と生成）へ移動し、SizePicker と生成ボタンに Tab で到達できることを確認
  const tocBtnGen = findButton('目次');
  expect(tocBtnGen).toBeTruthy();
  await act(async () => tocBtnGen!.click());
  await flush();
  const genStepBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('.tutorial-neon-menu-item')).find(
    (el) => el.textContent?.includes('サンプル画像を生成'),
  );
  expect(genStepBtn).toBeTruthy();
  await act(async () => genStepBtn!.click());
  await flush();

  const genBar = container.querySelector<HTMLElement>('.generate-bar')!;
  const focusedRadios = new Set<Element>();
  for (let i = 0; i < 12; i++) {
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    });
    const active = document.activeElement;
    expect(overlay.contains(active) || genBar.contains(active)).toBe(true);
    if (active?.getAttribute('role') === 'radio' && genBar.contains(active)) {
      expect(active.getAttribute('aria-checked')).toBe('true');
      focusedRadios.add(active);
    }
  }
  expect(focusedRadios.size).toBe(1);

  // 目次からステップ 8（トークン設定）へ移動
  const tocBtn = findButton('目次');
  expect(tocBtn).toBeTruthy();
  await act(async () => tocBtn!.click());
  await flush();
  const tokenStepBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('.tutorial-neon-menu-item')).find(
    (el) => el.textContent?.includes('トークン設定'),
  );
  expect(tokenStepBtn).toBeTruthy();
  await act(async () => tokenStepBtn!.click());
  await flush();

  // バックアップ・Danger・辞書導線・目次は inert、トークン設定のみ操作可能
  expect(container.querySelector('#token-section')?.closest('[inert]')).toBeNull();
  expect(container.querySelector('#backup-section')?.closest('[inert]')).toBeTruthy();
  expect(container.querySelector('#danger-section')?.closest('[inert]')).toBeTruthy();
  expect(container.querySelector('.settings-toc')?.hasAttribute('inert')).toBe(true);
  // カード間隔を維持するためラッパーにも settings-content が付いている
  expect(container.querySelector('#backup-section')?.parentElement?.classList.contains('settings-content')).toBe(true);
  expect(container.querySelector('#appearance-section')?.parentElement?.classList.contains('settings-content')).toBe(true);

  // Tab で移動してもトークン設定とオーバーレイ内から出ない
  const tokenSection = container.querySelector<HTMLElement>('#token-section')!;
  for (let i = 0; i < 12; i++) {
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    });
    const active = document.activeElement;
    expect(overlay.contains(active) || tokenSection.contains(active)).toBe(true);
  }

  // 日本語 IME 変換中は Tab / Escape を横取りせず変換操作を維持する
  const imeTabEv = new KeyboardEvent('keydown', { key: 'Tab', isComposing: true, bubbles: true, cancelable: true });
  const imeEscEv = new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, cancelable: true });
  await act(async () => {
    window.dispatchEvent(imeTabEv);
    window.dispatchEvent(imeEscEv);
  });
  expect(imeTabEv.defaultPrevented).toBe(false);
  expect(imeEscEv.defaultPrevented).toBe(false);
  expect(container.querySelector('.tutorial-overlay-root')).toBeTruthy();

  // ネイティブのモーダル確認ダイアログが開いている間は Tab / Escape を横取りしない
  const modal = document.createElement('dialog');
  modal.setAttribute('open', '');
  const modalBtn = document.createElement('button');
  modalBtn.textContent = '確認';
  modal.appendChild(modalBtn);
  document.body.appendChild(modal);
  try {
    const tabEv = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    const escEv = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    await act(async () => {
      window.dispatchEvent(tabEv);
      window.dispatchEvent(escEv);
    });
    expect(tabEv.defaultPrevented).toBe(false);
    expect(escEv.defaultPrevented).toBe(false);
    expect(container.querySelector('.tutorial-overlay-root')).toBeTruthy();
  } finally {
    modal.remove();
  }
});
