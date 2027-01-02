// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { DialogProvider } from '../src/components/Dialogs';
import { clearAllData, setKV } from '../src/lib/db';
import { DEFAULT_GENERATION } from '../src/lib/generation';
import { DEFAULT_SETTINGS } from '../src/lib/settings';
import { emptyWorkspace } from '../src/lib/workspace';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// Minimal valid 1x1 PNG bytes encoded as base64
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function makeWorkspaceWithTagAndChar() {
  const ws = emptyWorkspace();
  ws.base.quality = [
    { id: 'q1', tag: 'masterpiece', enabled: true, weight: 1.2 },
    { id: 'q2', tag: 'bad_tag', enabled: true, weight: -1.5 },
  ];
  ws.characters = [
    {
      id: 'char-1',
      name: 'ヒロイン',
      enabled: true,
      center: { x: 0.3, y: 0.5 },
      tags: {
        ...emptyWorkspace().base,
        subject: [{ id: 's1', tag: '1girl', enabled: true, weight: 1 }],
      },
    },
  ];
  ws.negative = [{ id: 'n1', tag: 'lowres', enabled: true, weight: 1 }];
  return ws;
}

async function flush(ms = 40) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

async function waitFor<T>(fn: () => T | null | undefined, timeoutMs = 3000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = fn();
    if (val) return val;
    await flush(25);
  }
  throw new Error('waitFor timed out');
}

function setViewportWide(wide: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes('min-width: 1100px') ? wide : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('local provider switching, generation dispatch, and UI behavior (#269)', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;
  let originalFetch: typeof fetch;
  let originalCreateObjectURL: typeof URL.createObjectURL | undefined;
  let originalRevokeObjectURL: typeof URL.revokeObjectURL | undefined;
  let originalResizeObserver: typeof globalThis.ResizeObserver | undefined;

  beforeEach(async () => {
    await clearAllData();
    localStorage.clear();
    sessionStorage.clear();
    setViewportWide(true);
    originalFetch = globalThis.fetch;
    originalCreateObjectURL = URL.createObjectURL;
    originalRevokeObjectURL = URL.revokeObjectURL;
    originalResizeObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class MockResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    URL.createObjectURL = vi.fn(() => 'blob:mock-image');
    URL.revokeObjectURL = vi.fn();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
      root = null;
    }
    container.remove();
    globalThis.fetch = originalFetch;
    if (originalCreateObjectURL) URL.createObjectURL = originalCreateObjectURL;
    if (originalRevokeObjectURL) URL.revokeObjectURL = originalRevokeObjectURL;
    if (originalResizeObserver) {
      globalThis.ResizeObserver = originalResizeObserver;
    } else {
      delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
    }
    vi.restoreAllMocks();
  });

  async function mountApp() {
    root = createRoot(container);
    await act(async () => {
      root!.render(
        <DialogProvider>
          <App onResetAll={() => {}} />
        </DialogProvider>,
      );
    });
    await flush(80);
  }

  it('switches between NovelAI and sd-server without auto-generating, disables Anlas & free limits locally, and dispatches to the selected provider', async () => {
    await setKV('workspace', makeWorkspaceWithTagAndChar());
    await setKV('settings', {
      ...DEFAULT_SETTINGS,
      generationProvider: 'sd-server',
      sdServerUrl: 'http://127.0.0.1:8368',
      localModel: 'anima',
    });
    await setKV('generation', {
      ...DEFAULT_GENERATION,
      size: 'custom',
      customWidth: 1536,
      customHeight: 1536,
      steps: 64,
      sampler: 'dpm++2mv2',
      noiseSchedule: 'ays',
      seed: 12345,
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/sdcpp/v1/img_gen')) {
        return new Response(
          JSON.stringify({
            id: 'job-1',
            status: 'completed',
            result: { images: [{ b64_json: TINY_PNG_BASE64, seed: 12345 }] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected fetch: ${url} (${init?.method ?? 'GET'})`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await mountApp();

    // 1. No NovelAI token is set, yet no Anlas fetch or generation fetch occurred on mount
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.querySelector('.anlas-balance')).toBeNull();
    expect(container.querySelector('.anlas-cost-badge')).toBeNull();

    // 2. Generate button is enabled even without NovelAI token
    const generateBtn = await waitFor(() =>
      [...container.querySelectorAll<HTMLButtonElement>('.generate-bar button.btn-primary')].find((b) =>
        b.textContent?.includes('生成する'),
      ),
    );
    expect(generateBtn.disabled).toBe(false);

    // 3. Open Generate panel in dock: verify local custom size (1536x1536) and steps (64) were restored without free-tier clamp
    const genTabBtn = await waitFor(() =>
      [...container.querySelectorAll<HTMLButtonElement>('.dock-tab')].find((b) => b.textContent?.trim() === '生成'),
    );
    await act(async () => {
      genTabBtn.click();
    });
    expect(container.textContent).toContain('ローカル（sd-server / Anima）');
    expect(container.textContent).toContain('ローカル生成（無料枠制限なし）');
    expect(container.textContent).toContain('1536×1536');
    expect(container.textContent).not.toContain('NovelAI のトークンが未設定です');
    expect(container.textContent).not.toContain('28 steps を超えると');
    const stepsRange = container.querySelector<HTMLInputElement>('input[type="range"][max="150"]');
    expect(stepsRange?.value).toBe('64');

    // 4. Open Reference tab in dock: verify Precise Reference & Inpaint unavailable message
    const refTabBtn = await waitFor(() =>
      [...container.querySelectorAll<HTMLButtonElement>('.dock-tab')].find((b) => b.textContent?.includes('参照画像')),
    );
    await act(async () => {
      refTabBtn.click();
    });
    expect(container.textContent).toContain('ローカル生成（sd-server）では精密参照とインペイントは利用できません');

    // 5. Open Prompt Preview tab: verify converted local prompt is shown
    const promptTabBtn = await waitFor(() =>
      [...container.querySelectorAll<HTMLButtonElement>('.dock-tab')].find((b) => b.textContent?.includes('プロンプト')),
    );
    await act(async () => {
      promptTabBtn.click();
    });
    expect(container.textContent).toContain('(masterpiece:1.2), 1girl');
    expect(container.textContent).toContain('lowres, (bad_tag:1.5)');

    // 6. Select character tab: verify character coordinate checkbox is disabled & marked unavailable
    const charTab = await waitFor(() =>
      [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) =>
        b.textContent?.includes('ヒロイン'),
      ),
    );
    await act(async () => {
      charTab.click();
    });
    expect(container.textContent).toContain('ローカル非対応');
    expect(container.textContent).toContain('キャラクターの座標指定は利用できません');
    const centerCheckbox = [...container.querySelectorAll<HTMLInputElement>('.character-extra input[type="checkbox"]')][1];
    expect(centerCheckbox?.disabled).toBe(true);
    expect(centerCheckbox?.checked).toBe(true);

    // 7. Explicit click on "生成する" sends converted local prompt and local params to sd-server (no Authorization header)
    await act(async () => {
      generateBtn.click();
    });
    await flush(60);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0]!;
    expect(calledUrl).toBe('http://127.0.0.1:8368/sdcpp/v1/img_gen');
    expect((calledInit?.headers as Record<string, string>)?.Authorization).toBeUndefined();
    const sentBody = JSON.parse(String(calledInit?.body));
    expect(sentBody.prompt).toBe('(masterpiece:1.2), 1girl');
    expect(sentBody.negative_prompt).toBe('lowres, (bad_tag:1.5)');
    expect(sentBody.width).toBe(1536);
    expect(sentBody.height).toBe(1536);
    expect(sentBody.sample_params.sample_steps).toBe(64);
    expect(sentBody.sample_params.sample_method).toBe('dpm++2mv2');
    expect(sentBody.sample_params.scheduler).toBe('ays');

    // 8. Switch back to NovelAI via SettingsView: must NOT trigger any generation fetch
    const settingsBtn = container.querySelector<HTMLButtonElement>('button.tab-settings')!;
    await act(async () => {
      settingsBtn.click();
    });
    const novelaiRadio = await waitFor(() =>
      container.querySelector<HTMLInputElement>('input[name="generation-provider"][value="novelai"]'),
    );
    await act(async () => {
      novelaiRadio.click();
    });
    await flush(50);
    // Still only the 1 explicit local generation call (no auto-generation on switch)
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Return to workbench and verify NovelAI restrictions & character center coordinate are restored
    await act(async () => {
      settingsBtn.click();
    });
    await flush(40);
    const restoredCenterCheckbox = [
      ...container.querySelectorAll<HTMLInputElement>('.character-extra input[type="checkbox"]'),
    ][1];
    expect(restoredCenterCheckbox?.disabled).toBe(false);
    expect(restoredCenterCheckbox?.checked).toBe(true);

    // Generate button is now blocked because NovelAI token is unset
    const naiGenerateBtn = await waitFor(() =>
      [...container.querySelectorAll<HTMLButtonElement>('.generate-bar button.btn-primary')].find((b) =>
        b.textContent?.includes('生成する'),
      ),
    );
    expect(naiGenerateBtn.disabled).toBe(true);
    expect(naiGenerateBtn.title).toContain('トークンが未設定');
  });

  it('persists provider switching in narrow viewport mode and restores settings after remount', async () => {
    setViewportWide(false);
    await setKV('workspace', makeWorkspaceWithTagAndChar());
    // Save a NovelAI token to prove switching to sd-server suppresses Anlas fetches
    sessionStorage.setItem('nai-tagdeck-token', 'pst-dummy-token');

    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/user/subscription')) {
        return new Response(JSON.stringify({ tier: 3, trainingStepsLeft: { fixedTrainingStepsLeft: 1000, purchasedTrainingSteps: 0 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/sdcpp/v1/img_gen')) {
        return new Response(
          JSON.stringify({
            id: 'job-narrow',
            status: 'completed',
            result: { images: [{ b64_json: TINY_PNG_BASE64, seed: 777 }] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await mountApp();
    // Initial default is novelai, so Anlas subscription fetch may run once
    const initialCalls = fetchMock.mock.calls.length;

    // Open settings and switch to sd-server + custom URL + anima
    const settingsBtn = container.querySelector<HTMLButtonElement>('button.tab-settings')!;
    await act(async () => {
      settingsBtn.click();
    });
    const localRadio = await waitFor(() =>
      container.querySelector<HTMLInputElement>('input[name="generation-provider"][value="sd-server"]'),
    );
    await act(async () => {
      localRadio.click();
    });
    const animaRadio = await waitFor(() =>
      container.querySelector<HTMLInputElement>('input[name="local-model"][value="anima"]'),
    );
    await act(async () => {
      animaRadio.click();
    });
    // Wait for debounced IndexedDB persistence (300ms)
    await flush(450);

    // No generation fetch happened from switching
    expect(fetchMock.mock.calls.length).toBe(initialCalls);

    // Unmount and remount to verify persistence and zero Anlas fetches when starting in local mode
    await act(async () => {
      root!.unmount();
    });
    root = null;
    fetchMock.mockClear();

    await mountApp();
    // Starting in sd-server mode must NOT fetch NovelAI Anlas even though token is in sessionStorage
    expect(fetchMock).not.toHaveBeenCalled();

    // Narrow screen: GenerateBar is visible and can trigger local generation directly
    const generateBtn = await waitFor(() =>
      [...container.querySelectorAll<HTMLButtonElement>('.generate-bar button.btn-primary')].find((b) =>
        b.textContent?.includes('生成する'),
      ),
    );
    expect(generateBtn.disabled).toBe(false);
    await act(async () => {
      generateBtn.click();
    });
    await flush(60);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('http://127.0.0.1:8368/sdcpp/v1/img_gen');
    // Must never send NovelAI token to sd-server
    expect((init?.headers as Record<string, string>)?.Authorization).toBeUndefined();
  });
});
