// @vitest-environment jsdom
import { act, useReducer, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DialogProvider, useDialogs, type DialogApi } from '../src/components/Dialogs';
import { GenerateDock } from '../src/components/GenerateDock';
import { HistoryControls } from '../src/components/HistoryControls';
import { SeedLock } from '../src/components/SeedLock';
import { SizePicker } from '../src/components/SizePicker';
import type { SizeKey } from '../src/lib/generation';
import { ImageViewer } from '../src/components/ImageViewer';
import { Editor } from '../src/components/Editor';
import { useTagUndo } from '../src/hooks/useTagUndo';
import { TagInput } from '../src/components/TagInput';
import { PresetBar } from '../src/components/PresetBar';
import { emptyWorkspace, workspaceReducer } from '../src/lib/workspace';
import { DEFAULT_GENERATION } from '../src/lib/generation';
import type { GeneratedImage } from '../src/hooks/useImages';
import type { PresetStore } from '../src/hooks/usePresets';
import { SettingsView } from '../src/components/SettingsView';
import { DEFAULT_SETTINGS } from '../src/lib/settings';
import type { ThemePreference } from '../src/types';
import type { Dictionary } from '../src/hooks/useDictionary';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let container: HTMLDivElement;
let root: Root;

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

const mockPresets = (): PresetStore => ({
  presets: [],
  setPresets: () => {},
  activeId: null,
  setActiveId: () => {},
  persistence: [
    { status: 'idle', loaded: true, error: null },
    { status: 'idle', loaded: true, error: null },
  ],
});

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Dialogs initial focus', () => {
  it('focuses cancel for danger or initialFocus cancel, and the primary button otherwise', async () => {
    const restore = stubDialog();
    let dialogs!: DialogApi;
    function Harness() {
      dialogs = useDialogs();
      return null;
    }
    try {
      await act(async () => root.render(<DialogProvider><Harness /></DialogProvider>));

      let dangerPromise!: Promise<boolean>;
      await act(async () => {
        dangerPromise = dialogs.confirm('削除しますか？', { okLabel: '削除', danger: true });
      });
      expect(document.activeElement?.textContent).toBe('キャンセル');
      await act(async () => {
        (document.activeElement as HTMLButtonElement).click();
      });
      expect(await dangerPromise).toBe(false);

      let normalPromise!: Promise<boolean>;
      await act(async () => {
        normalPromise = dialogs.confirm('続けますか？', { okLabel: '続行' });
      });
      expect(document.activeElement?.textContent).toBe('続行');
      await act(async () => {
        (document.activeElement as HTMLButtonElement).click();
      });
      expect(await normalPromise).toBe(true);

      let cancelFocusPromise!: Promise<boolean>;
      await act(async () => {
        cancelFocusPromise = dialogs.confirm('保存できましたか？', { okLabel: '保存できた', initialFocus: 'cancel' });
      });
      expect(document.activeElement?.textContent).toBe('キャンセル');
      await act(async () => {
        (document.activeElement as HTMLButtonElement).click();
      });
      expect(await cancelFocusPromise).toBe(false);
    } finally {
      restore();
    }
  });
});

describe('GenerateDock tablist', () => {
  it('supports roving tabIndex, aria-controls, and arrow/Home/End navigation across 3 tabs', async () => {
    await act(async () =>
      root.render(
        <GenerateDock
          collapseSignal={0}
          history={{ canUndo: false, canRedo: false, undo: () => {}, redo: () => {}, status: '' }}
          error={null}
          onDismissError={() => {}}
          promptPanel={<div>prompt</div>}
          generatePanel={<div>generate</div>}
          referencePanel={<div>reference</div>}
        />,
      ),
    );
    const tablist = container.querySelector('[role="tablist"]')!;
    expect(tablist.querySelector('[aria-label="編集履歴"]')).toBeNull();
    expect(container.querySelector('.dock-bar [aria-label="編集履歴"] button[aria-label="元に戻す"]')).not.toBeNull();
    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs).toHaveLength(3);
    const [tab0, tab1, tab2] = tabs as [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement];
    expect(tab0.tabIndex).toBe(0);
    expect(tab1.tabIndex).toBe(-1);
    expect(tab2.tabIndex).toBe(-1);

    const panels = [...container.querySelectorAll<HTMLElement>('[role="tabpanel"]')];
    expect(panels).toHaveLength(3);
    expect(tab0.getAttribute('aria-controls')).toBe(panels[0]!.id);
    expect(panels[0]!.getAttribute('aria-labelledby')).toBe(tab0.id);

    await act(async () => {
      tab0.focus();
      tab0.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(document.activeElement).toBe(tab1);
    expect(tab1.tabIndex).toBe(0);
    expect(tab0.tabIndex).toBe(-1);
    expect(tab1.getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      tab1.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(document.activeElement).toBe(tab2);
    expect(tab2.tabIndex).toBe(0);
    expect(tab2.getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      tab2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    });
    expect(document.activeElement).toBe(tab0);
    expect(tab0.getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      tab0.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    });
    expect(document.activeElement).toBe(tab2);
    expect(tab2.getAttribute('aria-selected')).toBe('true');
  });

  it('copies the error message from the dock error banner', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    vi.useFakeTimers();

    await act(async () =>
      root.render(
        <GenerateDock
          collapseSignal={0}
          error="リクエストの内容が受け付けられませんでした（bad input）"
          onDismissError={() => {}}
          promptPanel={<div>prompt</div>}
          generatePanel={<div>generate</div>}
          referencePanel={<div>reference</div>}
        />,
      ),
    );

    const copyBtn = container.querySelector<HTMLButtonElement>('.gen-error button[aria-label="エラーをコピー"]')!;
    expect(copyBtn).not.toBeNull();
    await act(async () => {
      copyBtn.click();
    });
    expect(writeText).toHaveBeenCalledWith('リクエストの内容が受け付けられませんでした（bad input）');
    expect(copyBtn.getAttribute('aria-label')).toBe('エラーをコピー済み');

    await act(async () => {
      vi.advanceTimersByTime(1500);
    });
    expect(copyBtn.getAttribute('aria-label')).toBe('エラーをコピー');
  });
});

describe('SizePicker radiogroup', () => {
  it('shows the three standard sizes with dimension labels and keeps arrow navigation', async () => {
    function Harness({ initial }: { initial: SizeKey }) {
      const [size, setSize] = useState<SizeKey>(initial);
      return (
        <SizePicker
          size={size}
          customSize={{ width: 896, height: 1152 }}
          onSizeChange={(next) => setSize(next)}
        />
      );
    }
    await act(async () => root.render(<Harness initial="portrait" />));
    let radios = [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual([
      '縦 832×1216',
      '横 1216×832',
      '正方形 1024×1024',
    ]);
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1]);
    expect(radios[0]!.getAttribute('aria-checked')).toBe('true');

    await act(async () => {
      radios[0]!.focus();
      radios[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    radios = [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(document.activeElement).toBe(radios[1]);
    expect(radios[1]!.getAttribute('aria-checked')).toBe('true');
    expect(radios.map((r) => r.tabIndex)).toEqual([-1, 0, -1]);

    await act(async () => {
      radios[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    });
    radios = [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(document.activeElement).toBe(radios[2]);
    expect(radios[2]!.getAttribute('aria-checked')).toBe('true');

    await act(async () => {
      radios[2]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    radios = [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(document.activeElement).toBe(radios[0]);
    expect(radios[0]!.getAttribute('aria-checked')).toBe('true');
  });

  it('shows the active tall/wide/custom size as a fourth pictogram', async () => {
    const onSizeChange = vi.fn();
    await act(async () => root.render(
      <SizePicker size="tall" customSize={{ width: 896, height: 1152 }} onSizeChange={onSizeChange} />,
    ));
    let radios = [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual([
      '縦 832×1216',
      '横 1216×832',
      '正方形 1024×1024',
      '縦長 768×1344',
    ]);
    expect(radios[3]!.getAttribute('aria-checked')).toBe('true');

    await act(async () => root.render(
      <SizePicker size="custom" customSize={{ width: 896, height: 1152 }} onSizeChange={onSizeChange} />,
    ));
    radios = [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual([
      '縦 832×1216',
      '横 1216×832',
      '正方形 1024×1024',
      'カスタム 896×1152',
    ]);
    const custom = radios[3]!;
    expect(custom.getAttribute('aria-checked')).toBe('true');
    await act(async () => custom.click());
    expect(onSizeChange).toHaveBeenCalledWith('custom');
  });
});

describe('SeedLock', () => {
  it('shows a seed lock button only while a seed is fixed', async () => {
    const onClearSeed = vi.fn();
    function Harness({ seed }: { seed: number | null }) {
      return <SeedLock seed={seed} onClearSeed={onClearSeed} />;
    }
    await act(async () => root.render(<Harness seed={42} />));
    const button = container.querySelector<HTMLButtonElement>('.seed-lock')!;
    expect(button.getAttribute('aria-label')).toBe('シード 42 を解除してランダムに戻す');
    expect(button.querySelector('.seed-lock-value')?.textContent).toBe('42');
    await act(async () => button.click());
    expect(onClearSeed).toHaveBeenCalledTimes(1);

    await act(async () => root.render(<Harness seed={null} />));
    expect(container.querySelector('.seed-lock')).toBeNull();
  });

  it('keeps focus on the wrapper when the seed lock is cleared', async () => {
    function Harness() {
      const [seed, setSeed] = useState<number | null>(7);
      return <SeedLock seed={seed} onClearSeed={() => setSeed(null)} />;
    }
    await act(async () => root.render(<Harness />));
    const lock = container.querySelector<HTMLButtonElement>('.seed-lock')!;
    lock.focus();
    await act(async () => lock.click());
    expect(container.querySelector('.seed-lock')).toBeNull();
    expect(document.activeElement).toBe(container.querySelector('.seed-lock-wrap'));
  });
});

describe('Editor tablist', () => {
  it('keeps add and history controls outside the tablist and supports arrow navigation', async () => {
    const dictionary: Dictionary = {
      entries: [],
      loaded: true,
      error: null,
      save: async () => {},
      saveMany: async () => {},
      remove: async () => {},
      importEntries: async () => 0,
      restoreInitial: async () => 0,
    };
    await act(async () =>
      root.render(
        <DialogProvider>
          <Editor
            workspace={emptyWorkspace()}
            dispatch={() => {}}
            loaded
            dictionary={dictionary}
            syntax="brace"
            onCopy={() => {}}
            notify={() => {}}
            presets={mockPresets()}
            characterNegative=""
            onCharacterNegativeChange={() => {}}
            shown
          />
        </DialogProvider>,
      ),
    );
    const tablist = container.querySelector('[role="tablist"]')!;
    expect(tablist.querySelector('.editor-tab-add')).toBeNull();
    // ＋ と ? はタブ一覧と同じスクロール枠内の末尾に並ぶ（role="tablist" 外に置いて ARIA 構造を保つ）
    const tabsScroll = tablist.parentElement!;
    expect(tabsScroll.classList.contains('editor-tabs-scroll')).toBe(true);
    expect([...tabsScroll.children].map((el) => el.className)).toEqual([
      'editor-tablist',
      'editor-tab editor-tab-add',
      'help-btn editor-tab-help',
    ]);
    expect(tablist.closest('.editor-tabs')?.querySelector('[aria-label="編集履歴"]')).toBeNull();
    const tabs = [...tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs).toHaveLength(2);
    const [t0, t1] = tabs as [HTMLButtonElement, HTMLButtonElement];
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1]);

    const panel = container.querySelector<HTMLElement>('[role="tabpanel"]')!;
    expect(t0.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('aria-labelledby')).toBe(t0.id);

    await act(async () => {
      t0.focus();
      t0.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(document.activeElement).toBe(t1);
    expect(t1.getAttribute('aria-selected')).toBe('true');
    expect(t1.getAttribute('aria-controls')).toBe(container.querySelector('[role="tabpanel"]')?.id);
  });

  it('moves focus to the duplicated character tab and leaves the add button focused', async () => {
    const dictionary: Dictionary = {
      entries: [],
      loaded: true,
      error: null,
      save: async () => {},
      saveMany: async () => {},
      remove: async () => {},
      importEntries: async () => 0,
      restoreInitial: async () => 0,
    };
    let initial = emptyWorkspace();
    for (const name of ['A', 'B', 'C']) {
      initial = workspaceReducer(initial, { type: 'addCharacter' });
      initial = workspaceReducer(initial, { type: 'renameCharacter', id: initial.characters.at(-1)!.id, name });
    }
    function Harness() {
      const [workspace, rawDispatch] = useReducer(workspaceReducer, initial);
      const history = useTagUndo(workspace, rawDispatch);
      return (
        <DialogProvider>
          <Editor
            workspace={workspace}
            dispatch={history.dispatch}
            loaded
            dictionary={dictionary}
            syntax="brace"
            onCopy={() => {}}
            notify={() => {}}
            presets={mockPresets()}
            characterNegative=""
            onCharacterNegativeChange={() => {}}
            shown
          />
          <HistoryControls {...history} />
        </DialogProvider>
      );
    }
    await act(async () => root.render(<Harness />));
    const tabByName = (name: string) =>
      [...container.querySelectorAll<HTMLButtonElement>('.editor-tab-character')].find((tab) => tab.textContent === name)!;
    const names = () => [...container.querySelectorAll('.editor-tab-character')].map((tab) => tab.textContent);

    const add = container.querySelector<HTMLButtonElement>('button[aria-label="キャラクターを追加"]')!;
    add.focus();
    await act(async () => add.click());
    expect(document.activeElement).toBe(add);
    expect(names()).toEqual(['A', 'B', 'C', 'キャラ4']);

    await act(async () => tabByName('B').click());
    const duplicate = container.querySelector<HTMLButtonElement>('button[aria-label="B を複製"]')!;
    duplicate.focus();
    await act(async () => duplicate.click());
    expect(names()).toEqual(['A', 'B', 'B（コピー）', 'C', 'キャラ4']);
    expect(document.activeElement).toBe(tabByName('B（コピー）'));
    expect(document.activeElement?.getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    });
    expect(names()).toEqual(['A', 'B', 'C', 'キャラ4']);
    expect(document.activeElement).toBe(tabByName('B'));
    expect(tabByName('B').getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true }));
    });
    expect(names()).toEqual(['A', 'B', 'B（コピー）', 'C', 'キャラ4']);
    expect(document.activeElement).toBe(tabByName('B（コピー）'));
    expect(tabByName('B（コピー）').getAttribute('aria-selected')).toBe('true');

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    });
    const redo = container.querySelector<HTMLButtonElement>('button[aria-label="やり直す"]')!;
    redo.focus();
    await act(async () => redo.click());
    expect(document.activeElement).toBe(redo);
    expect(tabByName('B（コピー）').getAttribute('aria-selected')).toBe('true');
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    });
    expect(document.activeElement).toBe(redo);
    expect(names()).toEqual(['A', 'B', 'C', 'キャラ4']);

    await act(async () => tabByName('B').click());
    const duplicateForCheck = container.querySelector<HTMLButtonElement>('button[aria-label="B を複製"]')!;
    duplicateForCheck.focus();
    await act(async () => duplicateForCheck.click());
    await act(async () => tabByName('B').click());
    const checkbox = container.querySelector<HTMLInputElement>('input[aria-label="B（コピー） を生成に含める"]')!;
    checkbox.focus();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    });
    expect(names()).toEqual(['A', 'B', 'C', 'キャラ4']);
    expect(document.activeElement).toBe(tabByName('B'));
    expect(tabByName('B').getAttribute('aria-selected')).toBe('true');

    await act(async () => tabByName('B').click());
    const duplicateAgain = container.querySelector<HTMLButtonElement>('button[aria-label="B を複製"]')!;
    duplicateAgain.focus();
    await act(async () => duplicateAgain.click());
    const undo = container.querySelector<HTMLButtonElement>('button[aria-label="元に戻す"]')!;
    undo.focus();
    await act(async () => undo.click());
    expect(document.activeElement).toBe(undo);
    expect(tabByName('B').getAttribute('aria-selected')).toBe('true');
    expect(names()).toEqual(['A', 'B', 'C', 'キャラ4']);

    await act(async () => tabByName('B').click());
    const remove = container.querySelector<HTMLButtonElement>('button[aria-label="B を削除"]')!;
    await act(async () => remove.click());
    expect(names()).toEqual(['A', 'C', 'キャラ4']);
    const check = container.querySelector<HTMLInputElement>('input[aria-label="A を生成に含める"]')!;
    check.focus();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    });
    expect(names()).toEqual(['A', 'B', 'C', 'キャラ4']);
    expect(document.activeElement).toBe(check);
    expect(tabByName('B').getAttribute('aria-selected')).toBe('true');
  });

  it('moves focus to the restored tab when redo disables the focused generation checkbox', async () => {
    const dictionary: Dictionary = {
      entries: [],
      loaded: true,
      error: null,
      save: async () => {},
      saveMany: async () => {},
      remove: async () => {},
      importEntries: async () => 0,
      restoreInitial: async () => 0,
    };
    let initial = emptyWorkspace();
    for (let i = 0; i < 6; i++) {
      initial = workspaceReducer(initial, { type: 'addCharacter' });
      initial = workspaceReducer(initial, {
        type: 'renameCharacter',
        id: initial.characters.at(-1)!.id,
        name: `C${i + 1}`,
      });
    }
    initial = workspaceReducer(initial, { type: 'toggleCharacter', id: initial.characters[5]!.id });
    function Harness() {
      const [workspace, rawDispatch] = useReducer(workspaceReducer, initial);
      const history = useTagUndo(workspace, rawDispatch);
      return (
        <DialogProvider>
          <Editor
            workspace={workspace}
            dispatch={history.dispatch}
            loaded
            dictionary={dictionary}
            syntax="brace"
            onCopy={() => {}}
            notify={() => {}}
            presets={mockPresets()}
            characterNegative=""
            onCharacterNegativeChange={() => {}}
            shown
          />
        </DialogProvider>
      );
    }
    await act(async () => root.render(<Harness />));
    const tabByName = (name: string) =>
      [...container.querySelectorAll<HTMLButtonElement>('.editor-tab-character')].find((tab) => tab.textContent === name)!;
    await act(async () => tabByName('C1').click());
    const duplicate = container.querySelector<HTMLButtonElement>('button[aria-label="C1 を複製"]')!;
    await act(async () => duplicate.click());
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    });
    const check = container.querySelector<HTMLInputElement>('input[aria-label="C6 を生成に含める"]')!;
    expect(check.disabled).toBe(false);
    check.focus();
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true }));
    });
    expect(check.disabled).toBe(true);
    expect(document.activeElement).toBe(tabByName('C1（コピー）'));
    expect(tabByName('C1（コピー）').getAttribute('aria-selected')).toBe('true');
  });
});

describe('ImageViewer keyboard and live region', () => {
  it('prevents default on ArrowLeft/ArrowRight and announces remove readiness', async () => {
    vi.useFakeTimers();
    const restore = stubDialog();
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const image: GeneratedImage = {
      id: 'img-1',
      url: 'blob:test',
      blob: new Blob([], { type: 'image/png' }),
      seed: 123,
      width: 832,
      height: 1216,
      prompt: '1girl',
      characterPrompts: [],
      createdAt: 1000,
      downloaded: false,
      pinned: false,
    };
    try {
      await act(async () =>
        root.render(
          <ImageViewer
            image={image}
            hasPrev
            hasNext
            onPrev={onPrev}
            onNext={onNext}
            onClose={() => {}}
            onRemove={() => {}}
            onUseSeed={() => {}}
            onDownload={() => {}}
            onTogglePin={() => {}}
          />,
        ),
      );
      const dialog = container.querySelector('dialog')!;
      const left = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true });
      const right = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
      await act(async () => {
        dialog.dispatchEvent(left);
        dialog.dispatchEvent(right);
      });
      expect(left.defaultPrevented).toBe(true);
      expect(right.defaultPrevented).toBe(true);
      expect(onPrev).toHaveBeenCalledTimes(1);
      expect(onNext).toHaveBeenCalledTimes(1);

      const status = container.querySelector('[role="status"][aria-live="polite"]')!;
      expect(status.textContent).toBe('');
      await act(async () => {
        container.querySelector<HTMLButtonElement>('button[aria-label="削除"]')?.click();
      });
      expect(status.textContent).toBe('');
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(status.textContent).toContain('削除の準備ができました');
    } finally {
      restore();
    }
  });
});

describe('Listbox accessible labels', () => {
  it('provides aria-label on TagInput and PresetBar listboxes', async () => {
    await act(async () =>
      root.render(
        <DialogProvider>
          <TagInput label="品質" entries={[]} onAdd={() => {}} />
          <PresetBar
            store={mockPresets()}
            workspace={emptyWorkspace()}
            dispatch={() => {}}
            notify={() => {}}
            generation={DEFAULT_GENERATION}
            characterNegativePrompt=""
          />
        </DialogProvider>,
      ),
    );
    const listboxes = [...container.querySelectorAll('[role="listbox"]')];
    expect(listboxes).toHaveLength(2);
    for (const lb of listboxes) {
      expect(lb.getAttribute('aria-label')?.trim().length).toBeGreaterThan(0);
    }
  });
});

describe('SettingsView appearance theme picker', () => {
  it('provides system / light / dark radios and reports the selection', async () => {
    let theme: ThemePreference = 'system';
    function Harness() {
      const [value, setValue] = useState<ThemePreference>('system');
      theme = value;
      return (
        <SettingsView
          token={{ token: null, storage: 'local', save: () => true, clear: () => {} }}
          notify={() => {}}
          theme={value}
          onThemeChange={setValue}
          getBackup={() => ({
            dictionary: [],
            presets: [],
            workspace: emptyWorkspace(),
            settings: DEFAULT_SETTINGS,
            generation: DEFAULT_GENERATION,
          })}
          onImportBackup={async () => {}}
          onResetAll={() => {}}
          onShowFirstRun={() => {}}
          firstRunDisabled={false}
        />
      );
    }
    await act(async () => root.render(<DialogProvider><Harness /></DialogProvider>));
    const section = container.querySelector('section[aria-labelledby="appearance-title"]');
    expect(section).not.toBeNull();
    const radios = [...container.querySelectorAll<HTMLInputElement>('input[type="radio"][name="theme"]')];
    expect(radios.map((r) => r.value)).toEqual(['system', 'light', 'dark']);
    expect(radios.find((r) => r.value === 'system')?.checked).toBe(true);
    await act(async () => {
      radios.find((r) => r.value === 'dark')?.click();
    });
    expect(theme).toBe('dark');
    expect(radios.find((r) => r.value === 'dark')?.checked).toBe(true);
    expect(radios.find((r) => r.value === 'system')?.checked).toBe(false);
  });

  it('renders Settings section TOC links matching existing section anchors and conditional entries', async () => {
    const baseProps = {
      token: { token: null, storage: 'local' as const, save: () => true, clear: () => {} },
      notify: () => {},
      theme: 'system' as const,
      onThemeChange: () => {},
      getBackup: () => ({
        dictionary: [],
        presets: [],
        workspace: emptyWorkspace(),
        settings: DEFAULT_SETTINGS,
        generation: DEFAULT_GENERATION,
      }),
      onImportBackup: async () => {},
      onResetAll: () => {},
      onShowFirstRun: () => {},
      firstRunDisabled: false,
    };

    await act(async () => root.render(<DialogProvider><SettingsView {...baseProps} /></DialogProvider>));
    const nav = container.querySelector('nav.settings-toc[aria-label="設定セクション"]');
    expect(nav).not.toBeNull();
    const initialLinks = [...nav!.querySelectorAll<HTMLAnchorElement>('a.settings-toc-link')];
    expect(initialLinks.map((a) => a.textContent)).not.toContain('V5 利用枠');
    expect(initialLinks.map((a) => a.textContent)).not.toContain('タグ辞書');
    for (const link of initialLinks) {
      const targetId = link.getAttribute('href')?.replace(/^#/, '');
      expect(targetId && container.querySelector(`#${targetId}`), `${link.getAttribute('href')} の対象セクションがありません`).not.toBeNull();
    }

    await act(async () =>
      root.render(
        <DialogProvider>
          <SettingsView
            {...baseProps}
            onOpenDictionary={() => {}}
            dictionaryCount={42}
            anlas={{
              status: 'ready',
              loading: false,
              error: null,
              refresh: () => {},
              subscription: {
                tier: 3,
                fixedTrainingStepsLeft: 10000,
                purchasedTrainingSteps: 0,
                totalAnlas: 10000,
                expiresAt: null,
                usage: { percent: 80, isNegative: false, timeUntilNextPercent: null },
              },
            }}
          />
        </DialogProvider>,
      ),
    );
    const fullLinks = [...container.querySelectorAll<HTMLAnchorElement>('nav.settings-toc a.settings-toc-link')];
    expect(fullLinks.map((a) => a.textContent)).toContain('V5 利用枠');
    expect(fullLinks.map((a) => a.textContent)).toContain('タグ辞書');
    for (const link of fullLinks) {
      const targetId = link.getAttribute('href')?.replace(/^#/, '');
      expect(targetId && container.querySelector(`#${targetId}`), `${link.getAttribute('href')} の対象セクションがありません`).not.toBeNull();
    }
  });
});
