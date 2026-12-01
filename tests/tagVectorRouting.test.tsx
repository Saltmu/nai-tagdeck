// @vitest-environment jsdom
import { act, useReducer, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DialogProvider } from '../src/components/Dialogs';
import { Editor } from '../src/components/Editor';
import type { Dictionary } from '../src/hooks/useDictionary';
import type { PresetStore } from '../src/hooks/usePresets';
import { sampleDictionary } from '../src/lib/sampleDictionary';
import { emptyWorkspace, newCharacter, workspaceReducer } from '../src/lib/workspace';
import type { DictEntry, Workspace } from '../src/types';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const presets: PresetStore = {
  presets: [],
  persistence: [],
  setPresets: () => {},
  activeId: null,
  setActiveId: () => {},
};

interface HarnessRef {
  getWorkspace: () => Workspace;
  setEntries: (next: DictEntry[]) => void;
}

function Harness({ initialEntries, onReady }: { initialEntries: DictEntry[]; onReady: (ref: HarnessRef) => void }) {
  const [workspace, dispatch] = useReducer(workspaceReducer, undefined, () => {
    const base = emptyWorkspace();
    const c = newCharacter(0);
    c.name = 'キャラ1';
    return { ...base, characters: [c] };
  });
  const [entries, setEntries] = useState<DictEntry[]>(initialEntries);

  onReady({
    getWorkspace: () => workspace,
    setEntries,
  });

  const dictionary: Dictionary = {
    entries,
    loaded: true,
    error: null,
    save: async (entry) => {
      setEntries((prev) => [...prev.filter((item) => item.id !== entry.id), entry]);
    },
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
        notify={() => {}}
        presets={presets}
        characterNegative=""
        onCharacterNegativeChange={() => {}}
        shown
      />
    </DialogProvider>
  );
}

let container: HTMLDivElement;
let root: Root;
let harness!: HarnessRef;

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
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
  await act(async () => root.render(<Harness initialEntries={sampleDictionary()} onReady={(ref) => { harness = ref; }} />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('removes the top global tag input and suggests category moves for unclassified tags', async () => {
  // タブ直下の全体タグ追加欄は廃止されている
  expect(container.querySelector('input[aria-label="ベースにタグを追加"]')).toBeNull();

  // 未分類カテゴリに追加したタグには現在の辞書から移動候補を表示し、クリックで移動できる
  const unclassifiedInput = container.querySelector<HTMLInputElement>('input[aria-label="未分類にタグを追加"]')!;
  expect(unclassifiedInput).not.toBeNull();
  await type(unclassifiedInput, 'abandoned train station');
  await act(async () => unclassifiedInput.parentElement!.querySelector<HTMLButtonElement>('button')!.click());

  const suggestBtn = container.querySelector<HTMLButtonElement>(
    'button[aria-label="abandoned train station を候補カテゴリ「背景・場所」へ移動"]',
  );
  expect(suggestBtn).not.toBeNull();
  expect(suggestBtn?.textContent).toBe('候補: 背景・場所');
  await act(async () => suggestBtn!.click());

  expect(harness.getWorkspace().base.background.map((t) => [t.tag, t.weight])).toEqual([
    ['abandoned train station', 1],
  ]);
  expect(harness.getWorkspace().base.unclassified).toEqual([]);
});

it('does not attach a move suggestion when an unclassified tag has no vector evidence', async () => {
  const unclassifiedInput = container.querySelector<HTMLInputElement>('input[aria-label="未分類にタグを追加"]')!;
  await type(unclassifiedInput, 'completely unknown xyzzy');
  await act(async () => unclassifiedInput.parentElement!.querySelector<HTMLButtonElement>('button')!.click());

  expect(container.querySelector('button[aria-label^="completely unknown xyzzy を候補カテゴリ"]')).toBeNull();
  expect(harness.getWorkspace().base.unclassified.map((t) => t.tag)).toEqual(['completely unknown xyzzy']);
});
