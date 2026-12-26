// @vitest-environment jsdom
import { act, useReducer, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DialogProvider } from '../src/components/Dialogs';
import { Editor } from '../src/components/Editor';
import type { PromptSource } from '../src/components/PromptImportDialog';
import type { Dictionary } from '../src/hooks/useDictionary';
import type { PresetStore } from '../src/hooks/usePresets';
import { emptyWorkspace, workspaceReducer } from '../src/lib/workspace';
import type { DictEntry } from '../src/types';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const presets: PresetStore = {
  presets: [],
  persistence: [],
  setPresets: () => {},
  activeId: null,
  setActiveId: () => {},
};

interface HarnessApi {
  setEntries: (next: DictEntry[]) => void;
  getEntries: () => DictEntry[];
  setSave: (save: Dictionary['save']) => void;
  notifications: string[];
}

function Harness({ onReady }: { onReady: (api: HarnessApi) => void }) {
  const [workspace, dispatch] = useReducer(workspaceReducer, undefined, emptyWorkspace);
  const [entries, setEntries] = useState<DictEntry[]>([]);
  const notifications = useRef<string[]>([]);
  const saveRef = useRef<Dictionary['save']>(async (entry) => {
    setEntries((prev) => [...prev.filter((item) => item.id !== entry.id), entry]);
  });

  onReady({
    setEntries,
    getEntries: () => entries,
    setSave: (save) => {
      saveRef.current = save;
    },
    notifications: notifications.current,
  });

  const dictionary: Dictionary = {
    entries,
    loaded: true,
    error: null,
    save: (entry) => saveRef.current(entry),
    saveMany: async () => {},
    remove: async () => {},
    importEntries: async () => 0,
    restoreInitial: async () => 0,
  };

  return (
    <DialogProvider>
      <Editor
        workspace={workspace}
        dispatch={dispatch}
        loaded
        dictionary={dictionary}
        syntax="numeric"
        onCopy={() => {}}
        notify={(message) => {
          notifications.current.push(message);
        }}
        presets={presets}
        onPickPng={() => {}}
        onReadPng={(_source: PromptSource) => {}}
        characterNegative=""
        onCharacterNegativeChange={() => {}}
        shown
      />
    </DialogProvider>
  );
}

let container: HTMLDivElement;
let root: Root;
let api: HarnessApi;

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function click(element: HTMLElement) {
  await act(async () => element.click());
}

function addInput(label: string): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>(`input[aria-label="${label}にタグを追加"]`);
  if (!input) throw new Error(`入力欄が見つかりません: ${label}`);
  return input;
}

async function addTag(label: string, text: string) {
  const input = addInput(label);
  await type(input, text);
  const button = input.parentElement!.querySelector('button')!;
  await click(button);
}

beforeEach(async () => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  window.scrollTo = () => {};
  localStorage.clear();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<Harness onReady={(next) => { api = next; }} />);
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('registers a base tag with an alias, category, and row weight from inline TagRowEditor without a separate row dictionary button', async () => {
  await addTag('背景', 'custom flower');

  // タグ行の独立した辞書登録ボタンは廃止されている
  expect(container.querySelector('button[aria-label="custom flower を辞書に登録"]')).toBeNull();

  // 重みを調整してから単体編集を開く
  const strengthen = container.querySelector<HTMLButtonElement>('button[aria-label="custom flower を強める"]')!;
  await click(strengthen);

  const editBtn = container.querySelector<HTMLButtonElement>('button[aria-label="custom flower を編集"]')!;
  await click(editBtn);

  // 未登録タグであっても辞書反映チェックボックスは既定 OFF
  const dictCheck = container.querySelector<HTMLInputElement>('.tag-edit-dict-check input[type="checkbox"]')!;
  expect(dictCheck.checked).toBe(false);

  const aliasInput = container.querySelector<HTMLInputElement>('input[aria-label="custom flower の日本語名・読み"]')!;
  const catSelect = container.querySelector<HTMLSelectElement>('select[aria-label="custom flower のカテゴリ"]')!;
  expect(catSelect.value).toBe('');

  await type(aliasInput, '特別な花 とくべつなはな');
  expect(dictCheck.checked).toBe(true);
  await act(async () => {
    catSelect.value = JSON.stringify(['base', 'composition']);
    catSelect.dispatchEvent(new Event('change', { bubbles: true }));
  });

  const saveBtn = container.querySelector<HTMLButtonElement>('button[aria-label="保存"]')!;
  await click(saveBtn);

  expect(api.getEntries()).toHaveLength(1);
  expect(api.getEntries()[0]).toMatchObject({
    tag: 'custom flower',
    alias: '特別な花 とくべつなはな',
    category: 'composition',
    default_weight: 1.05,
  });
  expect(api.notifications).toContain('「custom flower」（特別な花 とくべつなはな）を辞書に登録しました');
});

it('registers from a character row and negative pane with the matching default category when dictionary sync is checked', async () => {
  // キャラ追加して切り替え
  const addCharBtn = container.querySelector<HTMLButtonElement>('button[aria-label="キャラクターを追加"]')!;
  await click(addCharBtn);
  const charTab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((el) => el.textContent === 'キャラ1')!;
  await click(charTab);

  await addTag('キャラ1 / 人物', 'silver hair');
  await click(container.querySelector<HTMLButtonElement>('button[aria-label="silver hair を編集"]')!);
  const charCat = container.querySelector<HTMLSelectElement>('select[aria-label="silver hair のカテゴリ"]')!;
  expect(charCat.value).toBe('');
  const charDictCheck = container.querySelector<HTMLInputElement>('.tag-edit-dict-check input[type="checkbox"]')!;
  expect(charDictCheck.checked).toBe(false);
  await click(charDictCheck);
  await click(container.querySelector<HTMLButtonElement>('button[aria-label="保存"]')!);
  expect(api.getEntries().some((e) => e.tag === 'silver hair' && e.category === 'subject')).toBe(true);

  // ネガティブタブでも同様に登録できる（既定 OFF のため明示的にチェックしてから保存）
  const negTab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((el) => el.textContent === 'ネガティブ')!;
  await click(negTab);
  await addTag('ネガティブ（Undesired Content）', 'blurry');
  await click(container.querySelector<HTMLButtonElement>('button[aria-label="blurry を編集"]')!);
  const negCat = container.querySelector<HTMLSelectElement>('select[aria-label="blurry のカテゴリ"]')!;
  expect(negCat.value).toBe('negative');
  const negDictCheck = container.querySelector<HTMLInputElement>('.tag-edit-dict-check input[type="checkbox"]')!;
  expect(negDictCheck.checked).toBe(false);
  await click(negDictCheck);
  await click(container.querySelector<HTMLButtonElement>('button[aria-label="保存"]')!);
  expect(api.getEntries().some((e) => e.tag === 'blurry' && e.category === 'negative')).toBe(true);
});

it('keeps the inline editor open and displays an error when saving to dictionary fails', async () => {
  api.setSave(async () => {
    throw new Error('disk full');
  });
  await addTag('背景', 'smile');
  await click(container.querySelector<HTMLButtonElement>('button[aria-label="smile を編集"]')!);
  await type(container.querySelector<HTMLInputElement>('input[aria-label="smile の日本語名・読み"]')!, '笑顔');
  await click(container.querySelector<HTMLButtonElement>('button[aria-label="保存"]')!);

  expect(container.querySelector('[role="alert"]')?.textContent).toContain('保存できませんでした');
  expect(container.querySelector<HTMLInputElement>('input[aria-label="smile の日本語名・読み"]')?.value).toBe('笑顔');
});
