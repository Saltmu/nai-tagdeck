// @vitest-environment jsdom
import { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getKV, listEntries, setKV } from '../src/lib/db';
import { requestImages } from '../src/lib/novelai';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

vi.mock('../src/lib/db', () => ({ getKV: vi.fn(), listEntries: vi.fn(), setKV: vi.fn() }));
vi.mock('../src/lib/novelai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/novelai')>()),
  requestImages: vi.fn(),
  fetchSubscription: vi.fn().mockRejectedValue(new Error('fetchSubscription is mocked out')),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let container: HTMLDivElement;
let root: Root;
const dialogMethods = ['showModal', 'close'] as const;
const originalDialogMethods = dialogMethods.map((name) =>
  Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, name),
);

function makeEmptyWorkspace(backgroundTag?: string) {
  return {
    base: {
      quality: [],
      style: [],
      count: [],
      background: backgroundTag ? [{ id: 'bg1', tag: backgroundTag, enabled: true, weight: 1 }] : [],
      weather: [],
      lighting: [],
      composition: [],
      atmosphere: [],
      unclassified: [],
    },
    negative: [],
    characters: [],
  };
}

const findButton = (label: string) =>
  Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  for (const name of dialogMethods) {
    Object.defineProperty(HTMLDialogElement.prototype, name, { configurable: true, value: vi.fn() });
  }
  localStorage.clear();
  sessionStorage.clear();
  vi.mocked(getKV).mockResolvedValue(undefined);
  vi.mocked(setKV).mockResolvedValue(undefined);
  vi.mocked(listEntries).mockResolvedValue([]);
  vi.mocked(requestImages).mockClear();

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

describe('tutorial overlay loading, error, and restart lifecycle', () => {
  it('shows loading overlay without empty-src images, suppresses welcome dialog and real generation, and ignores late resolution after close', async () => {
    const dataDeferred = createDeferred<{
      PRACTICE_TOKEN: string;
      createTutorialSampleWorkspace: () => ReturnType<typeof makeEmptyWorkspace>;
      createTutorialDictionary: () => Array<{ id: string; tag: string; alias: string; category: string }>;
    }>();
    const imgDeferred = createDeferred<{ getSampleIllustrationSrc: () => string }>();
    const createWorkspaceSpy = vi.fn(() => makeEmptyWorkspace('sunset'));

    vi.doMock('../src/tutorial/tutorialData', () => dataDeferred.promise);
    vi.doMock('../src/tutorial/SampleIllustration', () => imgDeferred.promise);
    vi.doMock('../src/components/TutorialOverlay', async () => ({
      TutorialOverlay: ({ onClose }: { onClose: () => void }) => (
        <div className="tutorial-overlay-root" role="dialog" aria-label="インタラクティブチュートリアル">
          <button type="button" onClick={onClose}>終了</button>
        </div>
      ),
    }));
    const [{ DialogProvider }, { default: App }] = await Promise.all([
      import('../src/components/Dialogs'),
      import('../src/App'),
    ]);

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
    await act(async () => {
      root.render(
        <DialogProvider>
          <App onResetAll={() => {}} />
        </DialogProvider>,
      );
    });

    // 準備中から状態表示と終了ボタンが出ている
    expect(container.querySelector('.tutorial-overlay-root')).toBeTruthy();
    expect(container.textContent).toContain('チュートリアルを準備しています…');
    expect(container.querySelector('.app-dialog')).toBeNull();

    // 空 src の画像が存在しない
    for (const img of container.querySelectorAll('img')) {
      expect(img.getAttribute('src')).not.toBe('');
    }

    // 準備中の Ctrl+Enter でも実生成は走らない
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true }));
    });
    expect(requestImages).not.toHaveBeenCalled();

    // 読み込み完了前に終了
    const closeBtn = findButton('終了');
    expect(closeBtn).toBeTruthy();
    await act(async () => closeBtn!.click());
    await vi.waitFor(() => expect(container.querySelector('.tutorial-overlay-root')).toBeNull());

    // 古い Promise が後から解決しても、終了済みのチュートリアルが再表示されない
    await act(async () => {
      dataDeferred.resolve({
        PRACTICE_TOKEN: 'pst-mock-tutorial-token',
        createTutorialSampleWorkspace: createWorkspaceSpy,
        createTutorialDictionary: () => [],
      });
      imgDeferred.resolve({ getSampleIllustrationSrc: () => 'data:image/webp;base64,LATE' });
      await Promise.all([dataDeferred.promise, imgDeferred.promise]);
    });
    expect(createWorkspaceSpy).not.toHaveBeenCalled();
    expect(container.querySelector('.tutorial-overlay-root')).toBeNull();
  });

  it('shows error overlay on practice data load failure and displays deferred welcome dialog after close', async () => {
    const dataDeferred = createDeferred<never>();
    vi.doMock('../src/tutorial/tutorialData', () => dataDeferred.promise);
    vi.doMock('../src/tutorial/SampleIllustration', async () => ({
      getSampleIllustrationSrc: () => 'data:image/webp;base64,MOCK',
    }));
    vi.doMock('../src/components/TutorialOverlay', async () => ({
      TutorialOverlay: () => <div className="tutorial-overlay-root" />,
    }));
    const [{ DialogProvider }, { default: App }] = await Promise.all([
      import('../src/components/Dialogs'),
      import('../src/App'),
    ]);

    window.history.pushState({}, '', '/?tutorial=1');
    await act(async () => {
      root.render(
        <DialogProvider>
          <App onResetAll={() => {}} />
        </DialogProvider>,
      );
    });

    expect(container.textContent).toContain('チュートリアルを準備しています…');
    expect(container.querySelector('.app-dialog')).toBeNull();

    await act(async () => {
      dataDeferred.reject(new Error('network error'));
      await dataDeferred.promise.catch(() => {});
    });

    await vi.waitFor(() => {
      expect(container.textContent).toContain('チュートリアルの練習データを読み込めませんでした。');
    });
    expect(container.querySelector('.app-dialog')).toBeNull();

    const closeBtn = findButton('終了');
    expect(closeBtn).toBeTruthy();
    await act(async () => closeBtn!.click());
    await vi.waitFor(() => {
      expect(container.querySelector('.tutorial-overlay-root')).toBeNull();
      const dialog = container.querySelector('.app-dialog');
      expect(dialog).toBeTruthy();
      expect(dialog?.textContent).toContain('nai-tagdeck へようこそ');
    });
  });

  it('shows error overlay with exit button when TutorialOverlay UI chunk fails and restores deferred welcome dialog on close', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.doMock('../src/tutorial/tutorialData', async () => ({
      PRACTICE_TOKEN: 'pst-mock-tutorial-token',
      createTutorialSampleWorkspace: () => makeEmptyWorkspace(),
      createTutorialDictionary: () => [],
    }));
    vi.doMock('../src/tutorial/SampleIllustration', async () => ({
      getSampleIllustrationSrc: () => 'data:image/webp;base64,MOCK',
    }));
    vi.doMock('../src/components/TutorialOverlay', async () => {
      throw new Error('chunk failed');
    });
    const [{ DialogProvider }, { default: App }] = await Promise.all([
      import('../src/components/Dialogs'),
      import('../src/App'),
    ]);

    window.history.pushState({}, '', '/?tutorial=1');
    await act(async () => {
      root.render(
        <DialogProvider>
          <App onResetAll={() => {}} />
        </DialogProvider>,
      );
    });

    await vi.waitFor(() => {
      expect(container.textContent).toContain('チュートリアル画面の読み込みに失敗しました。');
    });
    expect(container.querySelector('.app-dialog')).toBeNull();

    const closeBtn = findButton('終了');
    expect(closeBtn).toBeTruthy();
    await act(async () => closeBtn!.click());
    await vi.waitFor(() => {
      expect(container.querySelector('.tutorial-overlay-root')).toBeNull();
      const dialog = container.querySelector('.app-dialog');
      expect(dialog).toBeTruthy();
      expect(dialog?.textContent).toContain('nai-tagdeck へようこそ');
    });
    consoleErrorSpy.mockRestore();
  });

  it('ignores stale start resolution after restart and keeps only the latest session ready state', async () => {
    const createWorkspaceSpy = vi.fn(() => makeEmptyWorkspace('second-session-tag'));
    vi.doMock('../src/tutorial/tutorialData', async () => ({
      PRACTICE_TOKEN: 'pst-mock-tutorial-token',
      createTutorialSampleWorkspace: createWorkspaceSpy,
      createTutorialDictionary: () => [
        { id: 'd1', tag: 'second-session-tag', alias: '夕焼け ゆうやけ', category: 'background' },
      ],
    }));
    vi.doMock('../src/tutorial/SampleIllustration', async () => ({
      getSampleIllustrationSrc: () => 'data:image/webp;base64,SECOND',
    }));
    vi.doMock('../src/components/TutorialOverlay', async () => ({
      TutorialOverlay: ({
        onClose,
        stepIndex,
        totalSteps,
      }: {
        onClose: () => void;
        stepIndex: number;
        totalSteps: number;
      }) => (
        <div className="tutorial-overlay-root" role="dialog" aria-label="インタラクティブチュートリアル">
          <span className="tutorial-neon-step-num">{stepIndex + 1} / {totalSteps}</span>
          <button type="button" onClick={onClose}>終了</button>
        </div>
      ),
    }));
    const { useTutorialOverlay } = await import('../src/hooks/useTutorialOverlay');

    let api!: ReturnType<typeof useTutorialOverlay>;
    function Harness() {
      api = useTutorialOverlay(() => {});
      return null;
    }

    await act(async () => {
      root.render(<Harness />);
    });
    expect(api.status).toBe('idle');
    expect(api.active).toBe(false);
    expect(api.sandbox.images).toHaveLength(0);

    await act(async () => {
      api.start();
      api.start({ scene: 'generate' });
    });
    expect(api.status).toBe('loading');
    expect(api.step.id).toBe('generate');
    expect(api.sandbox.images).toHaveLength(0);

    // 読み込み中の simulateGenerate は空 URL 画像を作らない
    await act(async () => {
      api.sandbox.simulateGenerate();
    });
    expect(api.sandbox.images).toHaveLength(0);

    await vi.waitFor(() => {
      expect(api.status).toBe('ready');
    });
    // 1回目の開始の Promise ハンドラは破棄され、2回目のみ反映される
    expect(api.step.id).toBe('generate');
    expect(api.sandbox.images).toHaveLength(1);
    expect(api.sandbox.images[0]!.url).toBeTruthy();

    // 終了すると前回の練習画像がクリアされる
    await act(async () => {
      api.close();
    });
    expect(api.status).toBe('idle');
    expect(api.active).toBe(false);
    expect(api.sandbox.images).toHaveLength(0);
  });

  it('completes ?tutorial=1 auto-start under React StrictMode effect replay', async () => {
    vi.doMock('../src/tutorial/tutorialData', async () => ({
      PRACTICE_TOKEN: 'pst-mock-tutorial-token',
      createTutorialSampleWorkspace: () => makeEmptyWorkspace('sunset'),
      createTutorialDictionary: () => [
        { id: 'd1', tag: 'sunset', alias: '夕焼け ゆうやけ', category: 'background' },
      ],
    }));
    vi.doMock('../src/tutorial/SampleIllustration', async () => ({
      getSampleIllustrationSrc: () => 'data:image/webp;base64,STRICT',
    }));
    vi.doMock('../src/components/TutorialOverlay', async () => ({
      TutorialOverlay: ({ onClose, stepIndex, totalSteps }: { onClose: () => void; stepIndex: number; totalSteps: number }) => (
        <div className="tutorial-overlay-root" role="dialog" aria-label="インタラクティブチュートリアル">
          <span className="tutorial-neon-step-num">{stepIndex + 1} / {totalSteps}</span>
          <button type="button" onClick={onClose}>終了</button>
        </div>
      ),
    }));
    const [{ DialogProvider }, { default: App }] = await Promise.all([
      import('../src/components/Dialogs'),
      import('../src/App'),
    ]);

    window.history.pushState({}, '', '/?tutorial=1');
    await act(async () => {
      root.render(
        <StrictMode>
          <DialogProvider>
            <App onResetAll={() => {}} />
          </DialogProvider>
        </StrictMode>,
      );
    });

    await vi.waitFor(() => {
      expect(container.querySelector('.tutorial-overlay-root')).toBeTruthy();
      expect(container.querySelector('.tutorial-neon-step-num')).toBeTruthy();
    });
    expect(container.textContent).not.toContain('チュートリアルを準備しています…');
    expect(container.querySelector('.app-dialog')).toBeNull();
  });
});
