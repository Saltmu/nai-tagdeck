// @vitest-environment jsdom
import { act, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CategorySection } from '../src/components/CategorySection';
import { DialogProvider } from '../src/components/Dialogs';
import { Editor } from '../src/components/Editor';
import type { Dictionary } from '../src/hooks/useDictionary';
import type { PresetStore } from '../src/hooks/usePresets';
import { useTagRegistration } from '../src/hooks/useTagRegistration';
import { useTagUndo } from '../src/hooks/useTagUndo';
import {
  BASE_CATEGORY_GROUPS,
  CHARACTER_CATEGORY_GROUPS,
  CHARACTER_CATEGORY_KEYS,
  PROMPT_CATEGORY_KEYS,
} from '../src/lib/categories';
import { BASE, emptyGroups, emptyWorkspace, normalizeWorkspace, workspaceReducer } from '../src/lib/workspace';
import type { DictEntry, WorkTag, Workspace } from '../src/types';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (!('ResizeObserver' in globalThis)) {
  Object.assign(globalThis, { ResizeObserver: ResizeObserverStub });
}

function makeTag(id: string, tag: string, opts: Partial<WorkTag> = {}): WorkTag {
  return { id, tag, enabled: true, weight: 1, ...opts };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('カテゴリ集約と集約カード内操作', () => {
  it('ベース・キャラ集約グループ内の内部カテゴリ順がプロンプト出力順と一致する', () => {
    for (const group of BASE_CATEGORY_GROUPS) {
      const indices = group.categories.map((c) => PROMPT_CATEGORY_KEYS.indexOf(c));
      expect(indices).toEqual([...indices].sort((a, b) => a - b));
    }
    for (const group of CHARACTER_CATEGORY_GROUPS) {
      const indices = group.categories.map((c) => CHARACTER_CATEGORY_KEYS.indexOf(c));
      expect(indices).toEqual([...indices].sort((a, b) => a - b));
    }
    const compGroup = BASE_CATEGORY_GROUPS.find((g) => g.id === 'composition')!;
    expect(compGroup.categories).toEqual(['effect', 'composition']);
    expect(compGroup.defaultCategory).toBe('composition');
  });

  it('集約カード内の並べ替え（ボタン・ドラッグ）で内部カテゴリ境界をまたいで正しく移動し、同名タグの重み・ON/OFFも保持する', async () => {
    const initial: Workspace = emptyWorkspace();
    initial.base.quality = [
      makeTag('q1', 'masterpiece', { weight: 1.2, enabled: true }),
      makeTag('q2', 'best quality', { weight: 1, enabled: true }),
    ];
    initial.base.style = [
      makeTag('s1', 'masterpiece', { weight: 0.8, enabled: false }),
      makeTag('s2', 'anime coloring', { weight: 1, enabled: true }),
    ];

    let latest: Workspace = initial;
    function Harness() {
      const [ws, dispatch] = useReducer(workspaceReducer, initial);
      latest = ws;
      const group = BASE_CATEGORY_GROUPS[0]!;
      return (
        <DialogProvider>
          <CategorySection
            target={BASE}
            category={group.id}
            title={group.label}
            tags={ws.base[group.id]}
            groupCategories={group.categories}
            tagsByCategory={ws.base}
            defaultInsertCategory={group.defaultCategory}
            dispatch={dispatch}
            entries={[]}
            syntax="numeric"
            isKnown={() => false}
            onCopy={vi.fn()}
            notify={vi.fn()}
          />
        </DialogProvider>
      );
    }

    await act(async () => root.render(<Harness />));

    // 並べ替えモードを ON
    const sortBtn = container.querySelector<HTMLButtonElement>('button[aria-label="並べ替え"]')!;
    await act(async () => sortBtn.click());

    const rowLabels = () => [...container.querySelectorAll('.tag-row .tag-text-stack')].map((el) => el.textContent);
    expect(rowLabels()).toEqual(['masterpiece', 'best quality', 'masterpiece', 'anime coloring']);

    // q2 (best quality, quality の末尾) を 1 つ下（style 先頭の s1 の後ろ）へ移動
    const downButtons = () => [...container.querySelectorAll<HTMLButtonElement>('button[aria-label$=" を下へ"]')];
    const upButtons = () => [...container.querySelectorAll<HTMLButtonElement>('button[aria-label$=" を上へ"]')];

    await act(async () => downButtons()[1]!.click());
    expect(rowLabels()).toEqual(['masterpiece', 'masterpiece', 'best quality', 'anime coloring']);
    expect(latest.base.quality.map((t) => t.id)).toEqual(['q1']);
    expect(latest.base.style.map((t) => t.id)).toEqual(['s1', 'q2', 's2']);

    // q1 (masterpiece, weight=1.2, enabled=true) を下へ移動 → s1 (同名 masterpiece, weight=0.8, enabled=false) を消さず保持する
    await act(async () => downButtons()[0]!.click());
    expect(rowLabels()).toEqual(['masterpiece', 'masterpiece', 'best quality', 'anime coloring']);
    expect(latest.base.quality).toEqual([]);
    expect(latest.base.style.map((t) => ({ id: t.id, weight: t.weight, enabled: t.enabled }))).toEqual([
      { id: 's1', weight: 0.8, enabled: false },
      { id: 'q1', weight: 1.2, enabled: true },
      { id: 'q2', weight: 1, enabled: true },
      { id: 's2', weight: 1, enabled: true },
    ]);

    // 逆に上方向への内部カテゴリまたぎ移動も確認
    const initial2: Workspace = emptyWorkspace();
    initial2.base.quality = [makeTag('q1', 'a'), makeTag('q2', 'b')];
    initial2.base.style = [makeTag('s1', 'c'), makeTag('s2', 'd')];

    let latest2: Workspace = initial2;
    function HarnessUp() {
      const [ws, dispatch] = useReducer(workspaceReducer, initial2);
      latest2 = ws;
      const group = BASE_CATEGORY_GROUPS[0]!;
      return (
        <DialogProvider>
          <CategorySection
            target={BASE}
            category={group.id}
            title={group.label}
            tags={ws.base[group.id]}
            groupCategories={group.categories}
            tagsByCategory={ws.base}
            defaultInsertCategory={group.defaultCategory}
            dispatch={dispatch}
            entries={[]}
            syntax="numeric"
            isKnown={() => false}
            onCopy={vi.fn()}
            notify={vi.fn()}
          />
        </DialogProvider>
      );
    }

    await act(async () => root.render(<HarnessUp />));
    const sortBtn2 = container.querySelector<HTMLButtonElement>('button[aria-label="並べ替え"]')!;
    await act(async () => sortBtn2.click());
    // s1 ('c', index 2) を上へ → q2 ('b') の前に挿入される
    await act(async () => upButtons()[2]!.click());
    expect(rowLabels()).toEqual(['a', 'c', 'b', 'd']);
    expect(latest2.base.quality.map((t) => t.id)).toEqual(['q1', 's1', 'q2']);
    expect(latest2.base.style.map((t) => t.id)).toEqual(['s2']);
  });

  it('人物グループの quickPicks（girl/boy/other）が appearance にある既存タグも含めてグループ全体で排他適用される', async () => {
    const initial: Workspace = emptyWorkspace();
    initial.characters = [
      {
        id: 'c1',
        name: 'キャラ1',
        enabled: true,
        tags: {
          ...emptyGroups(),
          appearance: [makeTag('g1', 'girl', { weight: 1.1 }), makeTag('h1', 'long hair')],
        },
      },
    ];

    let latest: Workspace = initial;
    const dispatchedActions: unknown[] = [];
    function Harness() {
      const [ws, rawDispatch] = useReducer(workspaceReducer, initial);
      latest = ws;
      const dispatch = (action: Parameters<typeof rawDispatch>[0]) => {
        dispatchedActions.push(action);
        rawDispatch(action);
      };
      const group = CHARACTER_CATEGORY_GROUPS[0]!; // 人物 (subject + appearance)
      const ch = ws.characters[0]!;
      return (
        <DialogProvider>
          <CategorySection
            target={ch.id}
            scopeLabel={ch.name}
            category={group.id}
            title={group.label}
            tags={ch.tags[group.id]}
            groupCategories={group.categories}
            tagsByCategory={ch.tags}
            defaultInsertCategory={group.defaultCategory}
            quickPicks={['girl', 'boy', 'other']}
            quickPicksMode="one"
            dispatch={dispatch}
            entries={[]}
            syntax="numeric"
            isKnown={() => false}
            onCopy={vi.fn()}
            notify={vi.fn()}
          />
        </DialogProvider>
      );
    }

    await act(async () => root.render(<Harness />));

    const chip = (label: string) =>
      [...container.querySelectorAll<HTMLButtonElement>('.quick-pick-chip')].find((b) => b.textContent === label)!;

    // appearance にある girl が選択中と表示される
    expect(chip('girl').getAttribute('aria-pressed')).toBe('true');

    // boy を選ぶと 1 アクションで appearance の girl が外れ、subject 先頭に boy が入る
    await act(async () => chip('boy').click());
    expect(dispatchedActions).toHaveLength(1);
    expect(latest.characters[0]!.tags.subject.map((t) => t.tag)).toEqual(['boy']);
    expect(latest.characters[0]!.tags.appearance.map((t) => t.tag)).toEqual(['long hair']);
    expect(chip('boy').getAttribute('aria-pressed')).toBe('true');
    expect(chip('girl').getAttribute('aria-pressed')).toBe('false');

    // appearance に other がある状態で other をクリックすると外れる
    const initialRemove: Workspace = emptyWorkspace();
    initialRemove.characters = [
      {
        id: 'c1',
        name: 'キャラ1',
        enabled: true,
        tags: {
          ...emptyGroups(),
          appearance: [makeTag('o1', 'other')],
        },
      },
    ];
    let latestRemove = initialRemove;
    function HarnessRemove() {
      const [ws, dispatch] = useReducer(workspaceReducer, initialRemove);
      latestRemove = ws;
      const group = CHARACTER_CATEGORY_GROUPS[0]!;
      const ch = ws.characters[0]!;
      return (
        <DialogProvider>
          <CategorySection
            target={ch.id}
            scopeLabel={ch.name}
            category={group.id}
            title={group.label}
            tags={ch.tags[group.id]}
            groupCategories={group.categories}
            tagsByCategory={ch.tags}
            defaultInsertCategory={group.defaultCategory}
            quickPicks={['girl', 'boy', 'other']}
            quickPicksMode="one"
            dispatch={dispatch}
            entries={[]}
            syntax="numeric"
            isKnown={() => false}
            onCopy={vi.fn()}
            notify={vi.fn()}
          />
        </DialogProvider>
      );
    }

    await act(async () => root.render(<HarnessRemove />));
    expect(chip('other').getAttribute('aria-pressed')).toBe('true');
    await act(async () => chip('other').click());
    expect(latestRemove.characters[0]!.tags.subject).toEqual([]);
    expect(latestRemove.characters[0]!.tags.appearance).toEqual([]);
  });

  it('集約カード内の連続ドラッグは内部カテゴリをまたいでも Undo 1 ステップにまとまり、通常移動とは混ざらない', async () => {
    const initial: Workspace = emptyWorkspace();
    initial.base.quality = [makeTag('q1', 'a'), makeTag('q2', 'b')];
    initial.base.style = [makeTag('s1', 'c'), makeTag('s2', 'd')];

    let api: ReturnType<typeof useTagUndo> | null = null;
    let latest: Workspace = initial;
    function Harness() {
      const [ws, rawDispatch] = useReducer(workspaceReducer, initial);
      const undo = useTagUndo(ws, rawDispatch);
      api = undo;
      latest = ws;
      return null;
    }

    await act(async () => root.render(<Harness />));

    // q1 を quality 内で moveTo → style へ drag moveTag → style 内で moveTo
    await act(async () => {
      api!.dispatch({ type: 'moveTo', target: BASE, category: 'quality', id: 'q1', index: 1 });
      api!.dispatch({
        type: 'moveTag',
        fromTarget: BASE,
        fromCategory: 'quality',
        id: 'q1',
        toTarget: BASE,
        toCategory: 'style',
        index: 1,
        preserveDuplicate: true,
        drag: true,
      });
      api!.dispatch({ type: 'moveTo', target: BASE, category: 'style', id: 'q1', index: 2 });
    });

    expect(latest.base.quality.map((t) => t.id)).toEqual(['q2']);
    expect(latest.base.style.map((t) => t.id)).toEqual(['s1', 's2', 'q1']);

    // 1 回の Undo でドラッグ開始前に戻る
    await act(async () => api!.undo());
    expect(latest.base.quality.map((t) => t.id)).toEqual(['q1', 'q2']);
    expect(latest.base.style.map((t) => t.id)).toEqual(['s1', 's2']);
    expect(api!.canUndo).toBe(false);

    // drag なしの通常の moveTag はドラッグとマージされない
    await act(async () => {
      api!.dispatch({ type: 'moveTo', target: BASE, category: 'quality', id: 'q1', index: 1 });
      api!.dispatch({
        type: 'moveTag',
        fromTarget: BASE,
        fromCategory: 'quality',
        id: 'q1',
        toTarget: BASE,
        toCategory: 'background',
      });
    });
    await act(async () => api!.undo());
    expect(latest.base.quality.map((t) => t.id)).toEqual(['q2', 'q1']);
    expect(latest.base.background).toEqual([]);
    expect(api!.canUndo).toBe(true);
  });

  it('他内部カテゴリへ移動済みの既存タグを再追加しても重複せず既存行を重み維持で ON に戻し、同名重複行の無改名編集・quickPicks も整合する', async () => {
    const initial: Workspace = emptyWorkspace();
    initial.base.style = [
      makeTag('s1', 'masterpiece', { enabled: false, weight: 1.3 }),
      makeTag('s2', 'masterpiece', { enabled: true, weight: 0.8 }),
    ];
    const dictEntries: DictEntry[] = [
      { id: 'd1', tag: 'masterpiece', category: 'quality', alias: '傑作', default_weight: 1, sort_order: 0, updated_at: '' },
    ];
    const onSaveDictionary = vi.fn(async () => null);

    let latest: Workspace = initial;
    function Harness() {
      const [ws, dispatch] = useReducer(workspaceReducer, initial);
      latest = ws;
      const group = BASE_CATEGORY_GROUPS[0]!; // 品質・画風 (quality + style)
      return (
        <DialogProvider>
          <CategorySection
            target={BASE}
            category={group.id}
            title={group.label}
            tags={ws.base[group.id]}
            groupCategories={group.categories}
            tagsByCategory={ws.base}
            defaultInsertCategory={group.defaultCategory}
            quickPicks={['masterpiece']}
            quickPicksMode="many"
            dispatch={dispatch}
            entries={dictEntries}
            syntax="numeric"
            isKnown={(t) => t === 'masterpiece'}
            onCopy={vi.fn()}
            notify={vi.fn()}
            onSaveDictionary={onSaveDictionary}
          />
        </DialogProvider>
      );
    }

    await act(async () => root.render(<Harness />));

    const chip = () => container.querySelector<HTMLButtonElement>('.quick-pick-chip')!;

    // 先頭が OFF でも後続に ON があるためチップは ON 表示
    expect(chip().getAttribute('aria-pressed')).toBe('true');

    // クリックすると重複行を削除せず両方 OFF にし、重みを保持する
    await act(async () => chip().click());
    expect(chip().getAttribute('aria-pressed')).toBe('false');
    expect(latest.base.style.map((t) => ({ id: t.id, enabled: t.enabled, weight: t.weight }))).toEqual([
      { id: 's1', enabled: false, weight: 1.3 },
      { id: 's2', enabled: false, weight: 0.8 },
    ]);

    // 入力欄から masterpiece を追加しても quality に複製せず style 側の既存行を ON に戻す
    const input = container.querySelector<HTMLInputElement>('.tag-input input')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, 'masterpiece');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const addBtn = [...container.querySelectorAll<HTMLButtonElement>('.tag-input button')].find((b) => b.textContent === '追加')!;
    await act(async () => addBtn.click());
    expect(latest.base.quality).toEqual([]);
    expect(latest.base.style.map((t) => ({ id: t.id, enabled: t.enabled, weight: t.weight }))).toEqual([
      { id: 's1', enabled: true, weight: 1.3 },
      { id: 's2', enabled: true, weight: 0.8 },
    ]);

    // 同名重複がある行を名前を変えずに編集・移動保存しても重複エラーにならない
    const editBtn = container.querySelectorAll<HTMLButtonElement>('button[aria-label="masterpiece を編集"]')[0]!;
    await act(async () => editBtn.click());
    const moveSelect = container.querySelector<HTMLSelectElement>('select.tag-edit-move')!;
    const bgOption = [...moveSelect.options].find((o) => o.textContent === '背景')!;
    await act(async () => {
      moveSelect.value = bgOption.value;
      moveSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const saveBtn = container.querySelector<HTMLButtonElement>('button[aria-label="保存"]')!;
    await act(async () => saveBtn.click());
    expect(container.querySelector('.tag-edit-error')).toBeNull();
    expect(latest.base.style.map((t) => t.id)).toEqual(['s2']);
    expect(latest.base.background.map((t) => ({ id: t.id, weight: t.weight }))).toEqual([{ id: 's1', weight: 1.3 }]);
  });

  it('集約先グループ内の他内部カテゴリに同名タグがある通常移動は重複追加せず、集約カード内の別内部カテゴリ既存名への改名も拒否する', async () => {
    // 背景の blue eyes を被写体（代表 subject）へ移動したとき、appearance に既存があれば subject へ重複追加しない
    const ws0: Workspace = emptyWorkspace();
    ws0.base.background = [makeTag('bg1', 'blue eyes', { weight: 1.4 })];
    ws0.base.appearance = [makeTag('ap1', 'blue eyes', { weight: 1.1 })];
    const moved = workspaceReducer(ws0, {
      type: 'moveTag',
      fromTarget: BASE,
      fromCategory: 'background',
      id: 'bg1',
      toTarget: BASE,
      toCategory: 'subject',
    });
    expect(moved.base.background).toEqual([]);
    expect(moved.base.subject).toEqual([]);
    expect(moved.base.appearance.map((t) => ({ id: t.id, weight: t.weight }))).toEqual([{ id: 'ap1', weight: 1.1 }]);

    // 品質・画風カード内で quality の行を style にある既存タグ名へ改名するとエラーになる
    const initial: Workspace = emptyWorkspace();
    initial.base.quality = [makeTag('q1', 'best quality')];
    initial.base.style = [makeTag('s1', 'watercolor')];
    let latest: Workspace = initial;
    function Harness() {
      const [ws, dispatch] = useReducer(workspaceReducer, initial);
      latest = ws;
      const group = BASE_CATEGORY_GROUPS[0]!;
      return (
        <DialogProvider>
          <CategorySection
            target={BASE}
            category={group.id}
            title={group.label}
            tags={ws.base[group.id]}
            groupCategories={group.categories}
            tagsByCategory={ws.base}
            defaultInsertCategory={group.defaultCategory}
            dispatch={dispatch}
            entries={[]}
            syntax="numeric"
            isKnown={() => false}
            onCopy={vi.fn()}
            notify={vi.fn()}
          />
        </DialogProvider>
      );
    }

    await act(async () => root.render(<Harness />));
    const editBtn = container.querySelector<HTMLButtonElement>('button[aria-label="best quality を編集"]')!;
    await act(async () => editBtn.click());
    const input = container.querySelector<HTMLInputElement>('input[aria-label="best quality のタグを編集"]')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, 'watercolor');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const saveBtn = container.querySelector<HTMLButtonElement>('button[aria-label="保存"]')!;
    await act(async () => saveBtn.click());
    expect(container.querySelector('.tag-edit-error')?.textContent).toContain('同じタグがこのカテゴリにあります');
    expect(latest.base.quality.map((t) => t.tag)).toEqual(['best quality']);
  });

  it('集約カード内の並べ替え後に読みを編集しても既存の辞書カテゴリを上書きせず、重複IDも正規化およびカテゴリ別操作で誤動作しない', async () => {
    // 1) normalizeWorkspace は異なるカテゴリ間で衝突した ID を重複解消する
    const restored = normalizeWorkspace({
      base: {
        quality: [{ id: 'dup-1', tag: 'masterpiece', enabled: true, weight: 1 }],
        style: [{ id: 'dup-1', tag: 'watercolor', enabled: true, weight: 1 }],
      },
      characters: [],
      negative: [],
    });
    expect(restored.base.quality[0]!.id).toBe('dup-1');
    expect(restored.base.style[0]!.id).not.toBe('dup-1');

    // 2) 未正規化で同一 ID が残るデータでも、style 側の行を削除したときに quality 側を誤削除しない
    const rawDup: Workspace = emptyWorkspace();
    rawDup.base.quality = [makeTag('same-id', 'masterpiece')];
    rawDup.base.style = [makeTag('same-id', 'watercolor')];
    let latestDup = rawDup;
    function DupHarness() {
      const [ws, dispatch] = useReducer(workspaceReducer, rawDup);
      latestDup = ws;
      const group = BASE_CATEGORY_GROUPS[0]!;
      return (
        <DialogProvider>
          <CategorySection
            target={BASE}
            category={group.id}
            title={group.label}
            tags={ws.base[group.id]}
            groupCategories={group.categories}
            tagsByCategory={ws.base}
            defaultInsertCategory={group.defaultCategory}
            dispatch={dispatch}
            entries={[]}
            syntax="numeric"
            isKnown={() => false}
            onCopy={vi.fn()}
            notify={vi.fn()}
          />
        </DialogProvider>
      );
    }
    await act(async () => root.render(<DupHarness />));
    const removeStyleBtn = container.querySelector<HTMLButtonElement>('button[aria-label="watercolor を削除"]')!;
    await act(async () => removeStyleBtn.click());
    expect(latestDup.base.quality.map((t) => t.tag)).toEqual(['masterpiece']);
    expect(latestDup.base.style).toEqual([]);

    // 3) style 登録済みのタグを quality 側へ並べ替えた後、読みだけ編集しても辞書カテゴリ style が維持される
    const savedEntries: DictEntry[] = [];
    const dictEntries: DictEntry[] = [
      { id: 'd-style', tag: 'watercolor', category: 'style', alias: '水彩', default_weight: 1, sort_order: 0, updated_at: '' },
    ];
    const wsSort: Workspace = emptyWorkspace();
    wsSort.base.quality = [makeTag('q1', 'watercolor')]; // 並べ替えで quality へ移った状態
    function RegHarness() {
      const [ws, dispatch] = useReducer(workspaceReducer, wsSort);
      const { upsertFromEditor } = useTagRegistration({
        entries: dictEntries,
        save: async (entry) => {
          savedEntries.push(entry);
        },
        notify: vi.fn(),
      });
      const group = BASE_CATEGORY_GROUPS[0]!;
      return (
        <DialogProvider>
          <CategorySection
            target={BASE}
            category={group.id}
            title={group.label}
            tags={ws.base[group.id]}
            groupCategories={group.categories}
            tagsByCategory={ws.base}
            defaultInsertCategory={group.defaultCategory}
            dispatch={dispatch}
            entries={dictEntries}
            syntax="numeric"
            isKnown={(t) => t === 'watercolor'}
            onCopy={vi.fn()}
            notify={vi.fn()}
            onSaveDictionary={upsertFromEditor}
          />
        </DialogProvider>
      );
    }
    await act(async () => root.render(<RegHarness />));
    const editBtn = container.querySelector<HTMLButtonElement>('button[aria-label="watercolor を編集"]')!;
    await act(async () => editBtn.click());
    const aliasInput = container.querySelector<HTMLInputElement>('input[aria-label="watercolor の日本語名・読み"]')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(aliasInput, '水彩画 すいさいが');
      aliasInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const saveBtn = container.querySelector<HTMLButtonElement>('button[aria-label="保存"]')!;
    await act(async () => saveBtn.click());
    expect(savedEntries).toHaveLength(1);
    expect(savedEntries[0]!.category).toBe('style');
    expect(savedEntries[0]!.alias).toBe('水彩画 すいさいが');
  });

  it('ターゲット間移動時の重複IDを新規採番で解消し、未分類の入力ドラフトは最後のタグ移動・削除後も保持される', async () => {
    // 1) キャラとベースで同一 ID を持つ状態でキャラ→ベースへ移動すると、移動先で新規 ID を採番し衝突しない
    const restored = normalizeWorkspace({
      base: { appearance: [{ id: 'shared-1', tag: 'blue eyes', enabled: true, weight: 1 }] },
      characters: [
        {
          id: 'c1',
          name: 'キャラ1',
          enabled: true,
          tags: { subject: [{ id: 'shared-1', tag: 'girl', enabled: true, weight: 1 }] },
        },
      ],
      negative: [],
    });
    const moved = workspaceReducer(restored, {
      type: 'moveTag',
      fromTarget: 'c1',
      fromCategory: 'subject',
      id: 'shared-1',
      toTarget: BASE,
      toCategory: 'subject',
    });
    expect(moved.base.appearance[0]!.id).toBe('shared-1');
    expect(moved.base.subject[0]!.tag).toBe('girl');
    expect(moved.base.subject[0]!.id).not.toBe('shared-1');
    // その後に subject→appearance へ並べ替えても両行が別 ID を保つ
    const sorted = workspaceReducer(moved, {
      type: 'moveTag',
      fromTarget: BASE,
      fromCategory: 'subject',
      id: moved.base.subject[0]!.id,
      toTarget: BASE,
      toCategory: 'appearance',
      index: 1,
      preserveDuplicate: true,
    });
    expect(sorted.base.appearance).toHaveLength(2);
    expect(new Set(sorted.base.appearance.map((t) => t.id)).size).toBe(2);

    // 3) ベース・キャラ両方で、未分類の入力欄にドラフトがある状態で最後の未分類タグを削除しても入力内容が失われない
    const emptyDict: Dictionary = {
      entries: [],
      loaded: true,
      error: null,
      save: async () => {},
      saveMany: async () => {},
      remove: async () => {},
      importEntries: async () => 0,
      restoreInitial: async () => 0,
    };
    const emptyPresets: PresetStore = {
      presets: [],
      persistence: [],
      setPresets: () => {},
      activeId: null,
      setActiveId: () => {},
    };
    const wsEditor: Workspace = emptyWorkspace();
    wsEditor.base.unclassified = [makeTag('u1', 'mystery tag')];
    function EditorHarness() {
      const [ws, dispatch] = useReducer(workspaceReducer, wsEditor);
      return (
        <DialogProvider>
          <Editor
            workspace={ws}
            dispatch={dispatch}
            loaded
            dictionary={emptyDict}
            syntax="numeric"
            onCopy={vi.fn()}
            notify={vi.fn()}
            presets={emptyPresets}
            characterNegative=""
            onCharacterNegativeChange={vi.fn()}
            shown
          />
        </DialogProvider>
      );
    }
    await act(async () => root.render(<EditorHarness />));
    const unclSection = () => container.querySelector<HTMLElement>('section[data-category="unclassified"]');
    const unclInput = () => unclSection()!.querySelector<HTMLInputElement>('.tag-input input')!;
    const setVal = (input: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    await act(async () => setVal(unclInput(), 'draft tag'));
    await act(async () => unclSection()!.querySelector<HTMLButtonElement>('button[aria-label="mystery tag を削除"]')!.click());
    expect(unclSection()).not.toBeNull();
    expect(unclInput().value).toBe('draft tag');
    // ドラフトを空にすれば未分類セクションが隠れる
    await act(async () => setVal(unclInput(), ''));
    expect(unclSection()).toBeNull();

    // キャラタブでもドラフトのみ残った未分類セクションが「すべて閉じる」「すべて開く」の対象になる
    const wsChar: Workspace = emptyWorkspace();
    wsChar.characters = [
      { id: 'c1', name: 'キャラ1', enabled: true, tags: { ...emptyGroups(), unclassified: [makeTag('cu1', 'char mystery')] } },
    ];
    function CharEditorHarness() {
      const [ws, dispatch] = useReducer(workspaceReducer, wsChar);
      return (
        <DialogProvider>
          <Editor
            workspace={ws}
            dispatch={dispatch}
            loaded
            dictionary={emptyDict}
            syntax="numeric"
            onCopy={vi.fn()}
            notify={vi.fn()}
            presets={emptyPresets}
            characterNegative=""
            onCharacterNegativeChange={vi.fn()}
            shown
          />
        </DialogProvider>
      );
    }
    await act(async () => root.render(<CharEditorHarness />));
    const charTab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) =>
      b.textContent?.includes('キャラ1'),
    )!;
    await act(async () => charTab.click());
    await act(async () => setVal(unclInput(), 'char draft'));
    await act(async () => unclSection()!.querySelector<HTMLButtonElement>('button[aria-label="char mystery を削除"]')!.click());
    expect(unclSection()).not.toBeNull();
    expect(unclInput().value).toBe('char draft');

    const toggleDisplayAction = async (label: string) => {
      const summary = container.querySelector<HTMLElement>('.tag-list-actions details summary')!;
      await act(async () => summary.click());
      const btn = [...container.querySelectorAll<HTMLButtonElement>('.tag-list-actions button')].find(
        (b) => b.textContent === label,
      )!;
      await act(async () => btn.click());
    };
    await toggleDisplayAction('すべて閉じる');
    expect(unclSection()!.querySelector<HTMLButtonElement>('.disclosure')!.getAttribute('aria-expanded')).toBe('false');
    await toggleDisplayAction('すべて開く');
    expect(unclSection()!.querySelector<HTMLButtonElement>('.disclosure')!.getAttribute('aria-expanded')).toBe('true');
    expect(unclInput().value).toBe('char draft');
  });

  it('タグ移動先に未分類を含め、複数内部カテゴリに跨るOFF同名タグの再追加でグループ内全行を重み維持でONに戻す', async () => {
    const initial: Workspace = emptyWorkspace();
    initial.base.quality = [makeTag('q1', 'masterpiece', { enabled: false, weight: 1.2 })];
    initial.base.style = [makeTag('s1', 'masterpiece', { enabled: false, weight: 0.8 })];
    let latest: Workspace = initial;
    function Harness() {
      const [ws, dispatch] = useReducer(workspaceReducer, initial);
      latest = ws;
      const group = BASE_CATEGORY_GROUPS[0]!;
      return (
        <DialogProvider>
          <CategorySection
            target={BASE}
            category={group.id}
            title={group.label}
            tags={ws.base[group.id]}
            groupCategories={group.categories}
            tagsByCategory={ws.base}
            defaultInsertCategory={group.defaultCategory}
            dispatch={dispatch}
            entries={[]}
            syntax="numeric"
            isKnown={() => false}
            onCopy={vi.fn()}
            notify={vi.fn()}
            characters={[{ id: 'c1', label: '1. キャラ1' }]}
          />
        </DialogProvider>
      );
    }

    await act(async () => root.render(<Harness />));

    // 入力欄から masterpiece を追加すると quality・style 両方の OFF 行が重み維持で ON になる
    const input = container.querySelector<HTMLInputElement>('.tag-input input')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, 'masterpiece');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const addBtn = [...container.querySelectorAll<HTMLButtonElement>('.tag-input button')].find((b) => b.textContent === '追加')!;
    await act(async () => addBtn.click());
    expect(latest.base.quality.map((t) => ({ id: t.id, enabled: t.enabled, weight: t.weight }))).toEqual([
      { id: 'q1', enabled: true, weight: 1.2 },
    ]);
    expect(latest.base.style.map((t) => ({ id: t.id, enabled: t.enabled, weight: t.weight }))).toEqual([
      { id: 's1', enabled: true, weight: 0.8 },
    ]);

    // 移動先プルダウンにベース・キャラそれぞれの「未分類」が含まれ、未分類へ移動できる
    const editBtn = container.querySelectorAll<HTMLButtonElement>('button[aria-label="masterpiece を編集"]')[0]!;
    await act(async () => editBtn.click());
    const moveSelect = container.querySelector<HTMLSelectElement>('select.tag-edit-move')!;
    const optionTexts = [...moveSelect.options].map((o) => o.textContent);
    expect(optionTexts).toContain('ベース / 未分類');
    expect(optionTexts).toContain('1. キャラ1 / 未分類');
    const baseUnclOption = [...moveSelect.options].find((o) => o.textContent === 'ベース / 未分類')!;
    await act(async () => {
      moveSelect.value = baseUnclOption.value;
      moveSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const saveBtn = container.querySelector<HTMLButtonElement>('button[aria-label="保存"]')!;
    await act(async () => saveBtn.click());
    expect(latest.base.unclassified.map((t) => t.id)).toEqual(['q1']);

    // 既登録 style タグ（quality 側へ並べ替え済み）を「未分類」へ移動＋辞書更新しても既存カテゴリ style を保持する
    const saved: DictEntry[] = [];
    const entries: DictEntry[] = [
      { id: 'd-st', tag: 'watercolor', category: 'style', alias: '水彩', default_weight: 1, sort_order: 0, updated_at: '' },
    ];
    const wsUncl: Workspace = emptyWorkspace();
    wsUncl.base.quality = [makeTag('q-st', 'watercolor'), makeTag('q-new', 'brand new tag')];
    function UnclDictHarness() {
      const [ws, dispatch] = useReducer(workspaceReducer, wsUncl);
      const { upsertFromEditor } = useTagRegistration({
        entries,
        save: async (entry) => {
          saved.push(entry);
        },
        notify: vi.fn(),
      });
      const group = BASE_CATEGORY_GROUPS[0]!;
      return (
        <DialogProvider>
          <CategorySection
            target={BASE}
            category={group.id}
            title={group.label}
            tags={ws.base[group.id]}
            groupCategories={group.categories}
            tagsByCategory={ws.base}
            defaultInsertCategory={group.defaultCategory}
            dispatch={dispatch}
            entries={entries}
            syntax="numeric"
            isKnown={(t) => t === 'watercolor'}
            onCopy={vi.fn()}
            notify={vi.fn()}
            onSaveDictionary={upsertFromEditor}
          />
        </DialogProvider>
      );
    }
    await act(async () => root.render(<UnclDictHarness />));
    // 既登録 watercolor を未分類へ移動＋辞書チェック ON → style を維持
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="watercolor を編集"]')!.click());
    const sel1 = container.querySelector<HTMLSelectElement>('select.tag-edit-move')!;
    const uncl1 = [...sel1.options].find((o) => o.textContent === '未分類')!;
    await act(async () => {
      sel1.value = uncl1.value;
      sel1.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const chk1 = container.querySelector<HTMLInputElement>('.tag-edit-dict-check input[type="checkbox"]')!;
    await act(async () => chk1.click());
    expect(container.querySelector('.tag-edit-move-note')?.textContent).toContain('登録済みのカテゴリを保ったまま');
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="保存"]')!.click());
    expect(saved[0]!.category).toBe('style');

    // 未登録 brand new tag を未分類へ移動＋辞書チェック ON → 案内どおり subject で登録
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="brand new tag を編集"]')!.click());
    const sel2 = container.querySelector<HTMLSelectElement>('select.tag-edit-move')!;
    const uncl2 = [...sel2.options].find((o) => o.textContent === '未分類')!;
    await act(async () => {
      sel2.value = uncl2.value;
      sel2.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const chk2 = container.querySelector<HTMLInputElement>('.tag-edit-dict-check input[type="checkbox"]')!;
    await act(async () => chk2.click());
    expect(container.querySelector('.tag-edit-move-note')?.textContent).toContain('「被写体」に登録されます');
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="保存"]')!.click());
    expect(saved[1]!.category).toBe('subject');
  });
});
