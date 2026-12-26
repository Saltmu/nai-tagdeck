// @vitest-environment jsdom
import { act, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CategorySection } from '../src/components/CategorySection';
import { DialogProvider } from '../src/components/Dialogs';
import {
  BASE_CATEGORY_GROUPS,
  CHARACTER_CATEGORY_GROUPS,
  CHARACTER_CATEGORY_KEYS,
  PROMPT_CATEGORY_KEYS,
} from '../src/lib/categories';
import { BASE, emptyGroups, emptyWorkspace, workspaceReducer } from '../src/lib/workspace';
import type { WorkTag, Workspace } from '../src/types';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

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
});
