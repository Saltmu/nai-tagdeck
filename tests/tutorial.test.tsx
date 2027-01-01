import fs from 'node:fs';
import path from 'node:path';
// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TutorialApp } from '../src/tutorial/TutorialApp';
import { SettingsView } from '../src/components/SettingsView';
import { TokenSettings } from '../src/components/TokenSettings';
import { DialogProvider, useDialogs } from '../src/components/Dialogs';
import { tutorialUrl } from '../src/lib/tutorialLinks';
import { TutorialOverlay } from '../src/components/TutorialOverlay';
import { useTutorialOverlay } from '../src/hooks/useTutorialOverlay';
import { getSampleIllustrationSrc, SampleIllustration } from '../src/tutorial/SampleIllustration';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

function clickButton(label: string) {
  const buttons = Array.from(container.querySelectorAll('button'));
  const target = buttons.find((b) => b.textContent?.trim() === label);
  if (!target) throw new Error(`Button not found: ${label}`);
  act(() => {
    target.click();
  });
}

describe('tutorial entry links', () => {
  it('renders tutorial links in SettingsView and TokenSettings opening in a new tab', async () => {
    const token = { token: '', storage: 'session' as const, save: vi.fn(), clear: vi.fn() };
    await act(async () => {
      root.render(
        <DialogProvider>
          <SettingsView
            token={token}
            notify={vi.fn()}
            theme="system"
            onThemeChange={vi.fn()}
            getBackup={vi.fn() as never}
            onImportBackup={vi.fn()}
            onResetAll={vi.fn()}
            onShowFirstRun={vi.fn()}
            firstRunDisabled={false}
          />
        </DialogProvider>,
      );
    });

    const howtoLink = Array.from(container.querySelectorAll('a')).find(
      (a) => a.textContent?.trim() === '操作チュートリアルを開く',
    );
    expect(howtoLink?.getAttribute('target')).toBe('_blank');
    expect(howtoLink?.getAttribute('href')).toContain('tutorial/?view=chapters');

    const tokenLink = Array.from(container.querySelectorAll('a')).find(
      (a) => a.textContent?.trim() === 'APIトークンの発行方法を見る',
    );
    expect(tokenLink?.getAttribute('target')).toBe('_blank');
    expect(tokenLink?.getAttribute('href')).toContain('scene=issue-token');
    expect(tokenLink?.getAttribute('href')).toContain('from=token-settings');
  });

  it('shows an overview under each how-to heading while closed', async () => {
    const token = { token: '', storage: 'session' as const, save: vi.fn(), clear: vi.fn() };
    await act(async () => {
      root.render(
        <DialogProvider>
          <SettingsView
            token={token}
            notify={vi.fn()}
            theme="system"
            onThemeChange={vi.fn()}
            getBackup={vi.fn() as never}
            onImportBackup={vi.fn()}
            onResetAll={vi.fn()}
            onShowFirstRun={vi.fn()}
            firstRunDisabled={false}
          />
        </DialogProvider>,
      );
    });
    expect([...container.querySelectorAll('.accordion-summary')].map((el) => el.textContent)).toEqual([
      'タグの例と辞書の読み込みを選び直せます',
      '辞書への登録から生成までの流れ',
      '作業内容は自動保存されます。生成画像は保存されません',
      '外部通信は NovelAI への生成時のみです',
    ]);
  });

  it('renders external tutorial link inside Dialogs choose options', async () => {
    let openChoose: (() => void) | undefined;
    function Trigger() {
      const dialogs = useDialogs();
      openChoose = () => {
        void dialogs.choose('説明', [{ value: 'sample', label: '見本', description: 'desc', primary: true }], {
          title: '初回案内',
          links: [{ label: 'チュートリアルで試す', href: tutorialUrl({ scene: 'example', from: 'first-run' }) }],
        });
      };
      return null;
    }

    HTMLDialogElement.prototype.showModal ??= function () {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close ??= function () {
      this.removeAttribute('open');
    };

    await act(async () => {
      root.render(
        <DialogProvider>
          <Trigger />
        </DialogProvider>,
      );
    });
    await act(async () => {
      openChoose?.();
    });

    const link = Array.from(container.querySelectorAll('a')).find(
      (a) => a.textContent?.includes('チュートリアルで試す'),
    );
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('href')).toContain('scene=example');
  });

  it('renders TokenSettings standalone with tutorial link', async () => {
    const token = { token: '', storage: 'session' as const, save: vi.fn(), clear: vi.fn() };
    await act(async () => {
      root.render(
        <DialogProvider>
          <TokenSettings token={token} notify={vi.fn()} />
        </DialogProvider>,
      );
    });
    const link = Array.from(container.querySelectorAll('a')).find(
      (a) => a.textContent?.trim() === 'APIトークンの発行方法を見る',
    );
    expect(link).toBeTruthy();
  });
});

describe('TutorialApp', () => {
  it('completes phases 1 through 4 without API calls or persistent storage writes', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      return new Response(new Uint8Array([0x52, 0x49, 0x46, 0x46]), {
        status: 200,
        headers: { 'Content-Type': 'image/webp', 'X-Mock-Url': url },
      });
    });
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');

    await act(async () => {
      root.render(<TutorialApp initialSearch="" />);
    });

    // フェーズ 1: 2 ペイン構成とトークン発行・登録
    expect(container.querySelector('.tutorial-app-frame')).toBeTruthy();
    expect(container.querySelector('.tutorial-coach-popover')).toBeTruthy();
    expect(container.textContent).toContain('夕暮れの街を歩く人物');
    clickButton('トークン発行から体験する');
    clickButton('Settings');
    clickButton('Account');
    clickButton('Get Persistent API Token');
    expect(container.textContent).toContain('Overwrite');
    clickButton('Overwrite');
    clickButton('コピー');
    clickButton('練習用トークンを貼り付け');
    clickButton('保存');

    // フェーズ 2: タグ編集（見本読込 → 日本語追加 → 重み調整 → 帽子 OFF → 生成）
    clickButton('タグの例と辞書を読み込む');

    // 日本語「夕焼け」で候補から sunset を選び、吹き出しに Before → After が表示される
    const tagInput = container.querySelector('input[placeholder*="夕焼け"]') as HTMLInputElement | null;
    expect(tagInput).toBeTruthy();
    await act(async () => {
      tagInput!.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(tagInput!, '夕焼け');
      tagInput!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const sunsetOption = Array.from(container.querySelectorAll('[role="option"]')).find((el) =>
      el.textContent?.includes('sunset'),
    ) as HTMLElement | undefined;
    expect(sunsetOption).toBeTruthy();
    await act(async () => {
      sunsetOption!.click();
    });
    expect(container.querySelector('.tutorial-coach-feedback')?.textContent).toContain('sunset');
    clickButton('確認して次へ');

    // 重み調整（TagRow の ＋ ボタン）
    const weightSection = container.querySelector('[data-coach-target="weight-control-row"]')!;
    const plusBtn = Array.from(weightSection.querySelectorAll('button')).find((b) =>
      b.getAttribute('aria-label')?.includes('を強める') || b.textContent?.trim() === '＋',
    );
    expect(plusBtn).toBeTruthy();
    await act(async () => {
      plusBtn!.click();
    });
    expect(container.querySelector('.tutorial-coach-feedback')?.textContent).toContain('重みを');
    clickButton('確認して次へ');

    // キャラ1の hat を OFF にする（TagRow のチェックボックス）
    const hatSection = container.querySelector('[data-coach-target="hat-toggle-row"]')!;
    const hatRow = Array.from(hatSection.querySelectorAll('.tag-row')).find((row) =>
      row.textContent?.includes('hat'),
    )!;
    const hatCheckbox = hatRow.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
    expect(hatCheckbox).toBeTruthy();
    await act(async () => {
      hatCheckbox!.click();
    });
    expect(hatRow.classList.contains('is-off')).toBe(true);
    expect(container.querySelector('.tutorial-coach-feedback')?.textContent).toContain('OFF');
    clickButton('確認して次へ');

    // サイズピクトグラム選択と「生成する」
    const landscapeRadio = container.querySelector('button[role="radio"][aria-label*="横"]') as HTMLButtonElement | null;
    expect(landscapeRadio).toBeTruthy();
    await act(async () => {
      landscapeRadio!.click();
    });
    expect(container.querySelector('.tutorial-coach-feedback')?.textContent).toContain('出力サイズを');
    clickButton('生成する');

    // フェーズ 3: 履歴上限（30 枚・80 MB）と自動破棄・ピン留め
    expect(container.textContent).toContain('上限 30 枚 / 80 MB');
    clickButton('上限到達をシミュレート（追加生成）');
    expect(container.textContent).toContain('自動破棄しました');
    clickButton('確認して次へ');

    // フェーズ 3: 画像詳細画面と NSFW 検知（2 モデル）
    const nsfwToggle = container.querySelector('.tutorial-nsfw-toggle') as HTMLButtonElement | null;
    expect(nsfwToggle).toBeTruthy();
    await act(async () => {
      nsfwToggle!.click();
    });
    expect(container.textContent).toContain('nsfwjs（MobileNetV2）');
    expect(container.textContent).toContain('nsfw-detector-android');
    clickButton('確認して次へ');

    // フェーズ 4: インペイント（マスク塗り・確定・下部バー「インペイント中」）
    const maskCell = container.querySelector('.tutorial-mask-cell') as HTMLButtonElement | null;
    expect(maskCell).toBeTruthy();
    await act(async () => {
      maskCell!.click();
    });
    clickButton('マスクを確定');
    expect(container.textContent).toContain('インペイント中');
    clickButton('確認して次へ');

    // フェーズ 4: 精密参照（V5・+5 Anlas・下部バー「精密参照 ON」）
    clickButton('練習用参照画像をセット');
    expect(container.textContent).toContain('精密参照 ON');
    expect(container.textContent).toContain('+5 Anlas');
    clickButton('確認して次へ');

    // 完了画面
    expect(container.textContent).toContain('準備完了です！');
    expect(container.textContent).toContain('nai-tagdeckで実際に生成する');

    // コピー手順を表示
    clickButton('プロンプトのコピー手順を見る');
    expect(container.textContent).toContain('ベースとキャラそれぞれの「コピー」ボタン');

    // NovelAI API など外部 URL への fetch は発生せず、同梱サンプル画像 URL のみ取得される
    expect(
      fetchSpy.mock.calls.every(([input]) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        return !/^https?:\/\//i.test(url);
      }),
    ).toBe(true);
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it('supports jumping directly to phases and chapters via URL query and phase bar', async () => {
    await act(async () => {
      root.render(<TutorialApp initialSearch="?view=chapters" />);
    });
    expect(container.querySelector('.tutorial-chapters')).toBeTruthy();
    expect(container.textContent).toContain('フェーズ 3：画像の確認と詳細画面');
    expect(container.textContent).toContain('フェーズ 4：応用機能（インペイント・精密参照）');

    clickButton('設定済み・タグ編集から始める');
    expect(container.textContent).toContain('タグの例と辞書を読み込む');

    clickButton('3. 確認・詳細');
    expect(container.textContent).toContain('上限 30 枚 / 80 MB');

    clickButton('4. 応用機能');
    expect(container.textContent).toContain('インペイント（部分描き直し・練習）');
  });

  it('shows token-settings return guidance when opened from token settings', async () => {
    await act(async () => {
      root.render(<TutorialApp initialSearch="?scene=issue-token&from=token-settings" />);
    });
    expect(container.textContent).toContain('NovelAIで実際に発行');

    // 完了画面までスキップ
    for (let i = 0; i < 20; i++) {
      const nextBtn = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === '次へ' && !b.disabled,
      );
      if (!nextBtn) break;
      act(() => nextBtn.click());
    }
    expect(container.textContent).toContain('元のタブでは「NovelAI のトークン」欄が開いたまま');
  });

  it('supports watch mode pause and resume', async () => {
    await act(async () => {
      root.render(<TutorialApp initialSearch="" />);
    });
    clickButton('見るだけ');
    clickButton('一時停止');
    expect(container.textContent).toContain('再生');
  });

  it('rejects real tokens in the practice input and does not overwrite system clipboard on practice copy', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    await act(async () => {
      root.render(<TutorialApp initialSearch="?scene=issue-token" />);
    });
    clickButton('Settings');
    clickButton('Account');
    clickButton('Get Persistent API Token');
    clickButton('Overwrite');
    clickButton('コピー');
    expect(writeText).not.toHaveBeenCalled();

    const tokenField = container.querySelector('input[type="password"]') as HTMLInputElement | null;
    expect(tokenField).toBeTruthy();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(tokenField!, 'pst-real-user-secret-token-123456');
      tokenField!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(tokenField!.value).toBe('');
    expect(container.textContent).toContain('実トークンは練習画面には入力できません');
  });

  it('restores document scrolling on narrow viewports in tutorial.css to override layout.css app-shell lock', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/tutorial/tutorial.css'), 'utf8');
    expect(css).toMatch(/@media\s*\(max-width:\s*1099px\)[\s\S]*html,\s*body\s*\{[^}]*overflow:\s*visible/);
    expect(css).toMatch(/@media\s*\(max-width:\s*1099px\)[\s\S]*#root\s*\{[^}]*height:\s*auto/);
  });
});

describe('TutorialOverlay and WebP SampleIllustration', () => {
  it('renders anime WebP images instead of inline SVG and switches variants by tag state', async () => {
    const daySrc = getSampleIllustrationSrc({ sunset: false, hat: false });
    const sunsetSrc = getSampleIllustrationSrc({ sunset: true, sunsetWeight: 1, hat: false });
    const strongSrc = getSampleIllustrationSrc({ sunset: true, sunsetWeight: 1.2, hat: false });
    const hatSrc = getSampleIllustrationSrc({ sunset: true, sunsetWeight: 1, hat: true });
    expect(new Set([daySrc, sunsetSrc, strongSrc, hatSrc]).size).toBe(4);

    await act(async () => {
      root.render(<SampleIllustration sunset sunsetWeight={1.2} hat={false} inpaintGlow referenceBadge="V5 精密参照" />);
    });
    expect(container.querySelector('svg')).toBeNull();
    const img = container.querySelector<HTMLImageElement>('img.tutorial-illustration-img');
    expect(img).toBeTruthy();
    expect(img?.getAttribute('src')).toBe(strongSrc);
    expect(container.querySelector('.tutorial-illustration-inpaint-mask')).toBeTruthy();
    expect(container.querySelector('.tutorial-illustration-badge')?.textContent).toBe('V5 精密参照');
  });

  it('launches overlay interactively on SettingsView click and tracks actions in memory without API calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      return new Response(new Uint8Array([0x52, 0x49, 0x46, 0x46]), {
        status: 200,
        headers: { 'Content-Type': 'image/webp', 'X-Mock-Url': url },
      });
    });
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const tabChanges: string[] = [];

    function OverlayHarness() {
      const overlay = useTutorialOverlay((next) => tabChanges.push(next));
      const token = { token: '', storage: 'session' as const, save: vi.fn(), clear: vi.fn() };
      return (
        <DialogProvider>
          <SettingsView
            token={token}
            notify={vi.fn()}
            theme="system"
            onThemeChange={vi.fn()}
            getBackup={vi.fn() as never}
            onImportBackup={vi.fn()}
            onResetAll={vi.fn()}
            onShowFirstRun={vi.fn()}
            firstRunDisabled={false}
            onStartTutorial={overlay.start}
          />
          {overlay.active && (
            <>
              <button
                type="button"
                data-testid="sim-add"
                onClick={() => overlay.sandbox.dispatch({ type: 'add', target: 'base', category: 'background', tag: 'sunset', weight: 1 })}
              >
                sim-add
              </button>
              <button type="button" data-testid="sim-gen" onClick={overlay.sandbox.simulateGenerate}>
                sim-gen
              </button>
              <span data-testid="tutorial-status">{overlay.status}</span>
              <span data-testid="img-count">{overlay.sandbox.images.length}</span>
              <TutorialOverlay
                step={overlay.step}
                stepIndex={overlay.stepIndex}
                totalSteps={overlay.totalSteps}
                showStepList={overlay.showStepList}
                onToggleStepList={() => overlay.setShowStepList((v) => !v)}
                feedback={overlay.feedback}
                stepCompleted={overlay.stepCompleted}
                onPrev={overlay.prevStep}
                onNext={overlay.nextStep}
                onSelectStep={overlay.goToStep}
                onClose={overlay.close}
                onEditButtonClick={overlay.notifyEditOpened}
              />
            </>
          )}
        </DialogProvider>
      );
    }

    await act(async () => {
      root.render(<OverlayHarness />);
    });

    const launchLink = Array.from(container.querySelectorAll('a')).find(
      (a) => a.textContent?.trim() === '操作チュートリアルを開く',
    )!;
    await act(async () => {
      launchLink.click();
    });
    expect(container.querySelector('.tutorial-overlay-root')).toBeTruthy();
    expect(container.querySelector('.tutorial-neon-bar')).toBeTruthy();
    expect(tabChanges[0]).toBe('editor');

    await vi.waitFor(() => {
      expect(container.querySelector('[data-testid="tutorial-status"]')?.textContent).toBe('ready');
    });

    // Step 2（タグ追加）へ進み、操作すると Before -> After フィードバックが出る
    clickButton('次へ');
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="sim-add"]')!.click();
    });
    expect(container.querySelector('.tutorial-neon-feedback')?.textContent).toContain('sunset');
    expect(container.textContent).toContain('確認して次へ');

    // 擬似生成でギャラリー画像がメモリ内のみ増加する
    const initialCount = Number(container.querySelector('[data-testid="img-count"]')?.textContent);
    expect(initialCount).toBe(1);
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="sim-gen"]')!.click();
    });
    expect(Number(container.querySelector('[data-testid="img-count"]')?.textContent)).toBe(initialCount + 1);

    // 終了ボタンでオーバーレイが閉じる
    clickButton('終了');
    expect(container.querySelector('.tutorial-overlay-root')).toBeNull();
    expect(
      fetchSpy.mock.calls.every(([input]) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        return !/^https?:\/\//i.test(url);
      }),
    ).toBe(true);
    expect(setItemSpy).not.toHaveBeenCalled();
  });
});
