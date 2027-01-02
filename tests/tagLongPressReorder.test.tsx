// @vitest-environment jsdom
import { act, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CategorySection } from '../src/components/CategorySection';
import { BASE, emptyWorkspace, workspaceReducer } from '../src/lib/workspace';
import type { WorkTag } from '../src/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function pointerEvent(type: string, { clientX = 40, clientY = 20, button = 0 } = {}): MouseEvent {
  return new MouseEvent(type, { bubbles: true, cancelable: true, button, clientX, clientY });
}

function makeTags(): WorkTag[] {
  return [
    { id: 't1', tag: 'masterpiece', enabled: true, weight: 1 },
    { id: 't2', tag: 'best quality', enabled: true, weight: 1.2 },
    { id: 't3', tag: 'detailed background', enabled: false, weight: 1 },
  ];
}

function setupRowRects(list: HTMLUListElement, rowHeight = 40) {
  const rows = Array.from(list.children) as HTMLElement[];
  rows.forEach((row, index) => {
    const top = index * rowHeight;
    vi.spyOn(row, 'getBoundingClientRect').mockImplementation(() => {
      const currentIndex = Array.from(list.children).indexOf(row);
      const currentTop = (currentIndex >= 0 ? currentIndex : index) * rowHeight;
      return {
        top: currentTop,
        bottom: currentTop + rowHeight,
        left: 16,
        right: 316,
        width: 300,
        height: rowHeight,
        x: 16,
        y: currentTop,
        toJSON: () => ({}),
      } as DOMRect;
    });
    // 初期位置確認用（型チェックを通すため top を参照）
    void top;
  });
}

function Harness({ filterQuery = '' }: { filterQuery?: string }) {
  const [ws, dispatch] = useReducer(workspaceReducer, undefined, () => {
    const base = emptyWorkspace();
    base.base.quality = makeTags();
    return base;
  });
  return (
    <CategorySection
      target={BASE}
      category="quality"
      tags={ws.base.quality}
      dispatch={dispatch}
      entries={[]}
      syntax="numeric"
      isKnown={() => true}
      onCopy={() => {}}
      notify={() => {}}
      filter={filterQuery ? { query: filterQuery, onlyEnabled: false } : undefined}
    />
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  for (const el of document.querySelectorAll('.tag-drag-ghost')) el.remove();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('タグの長押し並べ替え・半透明フロート・FLIP アニメーション', () => {
  it('通常モードでタグを長押しすると半透明フロートが表示され、ドラッグで順序が入れ替わり、直後のクリックで ON/OFF が誤発火しない', async () => {
    await act(async () => root.render(<Harness />));
    const list = container.querySelector<HTMLUListElement>('.tag-list')!;
    setupRowRects(list, 40);

    const animateCalls: Array<{ key: string | undefined; keyframes: Keyframe[] | PropertyIndexedKeyframes | null }> = [];
    for (const row of Array.from(list.children) as HTMLElement[]) {
      row.animate = vi.fn((keyframes) => {
        animateCalls.push({ key: row.dataset.tagRowKey, keyframes });
        return { cancel: vi.fn(), onfinish: null, oncancel: null } as unknown as Animation;
      });
    }

    const firstRow = list.children[0] as HTMLLIElement;
    const firstLabel = firstRow.querySelector<HTMLElement>('.tag-check')!;
    const firstCheckbox = firstRow.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(firstCheckbox.checked).toBe(true);

    // 長押し開始（待機中）
    await act(async () => {
      firstLabel.dispatchEvent(pointerEvent('pointerdown', { clientX: 40, clientY: 20 }));
    });
    expect(firstRow.classList.contains('is-pressing')).toBe(true);
    expect(document.querySelector('.tag-drag-ghost')).toBeNull();

    // 320ms 経過で長押し成立 → フロート出現 & 元行がプレースホルダー化
    await act(async () => {
      vi.advanceTimersByTime(320);
    });
    const ghost = document.querySelector<HTMLElement>('.tag-drag-ghost');
    expect(ghost).not.toBeNull();
    expect(ghost!.textContent).toContain('masterpiece');
    expect(ghost!.style.transform).toBe('translate3d(16px, 0px, 0)');
    expect(firstRow.classList.contains('is-drag-source')).toBe(true);
    expect(list.classList.contains('is-reordering')).toBe(true);

    // 2行目（y=60）へドラッグ → 順序入れ替え & FLIP アニメーション実行
    await act(async () => {
      window.dispatchEvent(pointerEvent('pointermove', { clientX: 40, clientY: 60 }));
    });
    const orderedNames = [...list.querySelectorAll('.tag-name')].map((el) => el.textContent);
    expect(orderedNames).toEqual(['best quality', 'masterpiece', 'detailed background']);
    expect(ghost!.style.transform).toBe('translate3d(16px, 40px, 0)');
    // 押し退けられた t2 に FLIP アニメーションが掛かり、ドラッグ元の t1 はスキップされる
    expect(animateCalls.some((c) => c.key === 't2')).toBe(true);
    expect(animateCalls.some((c) => c.key === 't1')).toBe(false);

    // ドロップ → フロート消去 & プレースホルダー解除
    await act(async () => {
      window.dispatchEvent(pointerEvent('pointerup', { clientX: 40, clientY: 60 }));
    });
    expect(document.querySelector('.tag-drag-ghost')).toBeNull();
    expect(list.classList.contains('is-reordering')).toBe(false);

    // 長押し直後の合成 click が来てもチェックボックスはトグルされない
    await act(async () => {
      firstLabel.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    const movedFirstCheckbox = list.children[1]!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(movedFirstCheckbox.checked).toBe(true);
  });

  it('長押し待機中に大きく動かす（スクロール意図）とキャンセルされ、短いタップでは通常の ON/OFF が機能する', async () => {
    await act(async () => root.render(<Harness />));
    const list = container.querySelector<HTMLUListElement>('.tag-list')!;
    setupRowRects(list, 40);

    const firstRow = list.children[0] as HTMLLIElement;
    const firstLabel = firstRow.querySelector<HTMLElement>('.tag-check')!;
    const firstCheckbox = firstRow.querySelector<HTMLInputElement>('input[type="checkbox"]')!;

    // 待機中に 16px 移動 → 長押しキャンセル
    await act(async () => {
      firstLabel.dispatchEvent(pointerEvent('pointerdown', { clientX: 40, clientY: 20 }));
      window.dispatchEvent(pointerEvent('pointermove', { clientX: 40, clientY: 36 }));
      vi.advanceTimersByTime(400);
    });
    expect(document.querySelector('.tag-drag-ghost')).toBeNull();
    expect(firstRow.classList.contains('is-pressing')).toBe(false);
    expect(firstRow.classList.contains('is-drag-source')).toBe(false);

    // 短いタップ（100ms）→ ドラッグせずチェックボックスの ON/OFF が動く
    await act(async () => {
      firstLabel.dispatchEvent(pointerEvent('pointerdown', { clientX: 40, clientY: 20 }));
      vi.advanceTimersByTime(100);
      window.dispatchEvent(pointerEvent('pointerup', { clientX: 40, clientY: 20 }));
      firstCheckbox.click();
    });
    expect(firstCheckbox.checked).toBe(false);
  });

  it('編集・重み・削除ボタン上の長押しではドラッグが開始せず、絞り込み中も長押し並べ替えは無効になる', async () => {
    await act(async () => root.render(<Harness />));
    const list = container.querySelector<HTMLUListElement>('.tag-list')!;
    setupRowRects(list, 40);

    const editBtn = container.querySelector<HTMLButtonElement>('button[aria-label="masterpiece を編集"]')!;
    await act(async () => {
      editBtn.dispatchEvent(pointerEvent('pointerdown', { clientX: 200, clientY: 20 }));
      vi.advanceTimersByTime(400);
    });
    expect(document.querySelector('.tag-drag-ghost')).toBeNull();

    // 絞り込み有効時は長押ししてもドラッグ不可
    await act(async () => root.render(<Harness filterQuery="master" />));
    const filteredLabel = container.querySelector<HTMLElement>('.tag-check')!;
    await act(async () => {
      filteredLabel.dispatchEvent(pointerEvent('pointerdown', { clientX: 40, clientY: 20 }));
      vi.advanceTimersByTime(400);
    });
    expect(document.querySelector('.tag-drag-ghost')).toBeNull();
  });

  it('prefers-reduced-motion: reduce のときは FLIP アニメーションをスキップしつつ順序入れ替えは正しく完了する', async () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn((query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    try {
      await act(async () => root.render(<Harness />));
      const list = container.querySelector<HTMLUListElement>('.tag-list')!;
      setupRowRects(list, 40);

      const animateSpies = (Array.from(list.children) as HTMLElement[]).map((row) => {
        const fn = vi.fn();
        row.animate = fn;
        return fn;
      });

      const firstLabel = list.children[0]!.querySelector<HTMLElement>('.tag-check')!;
      await act(async () => {
        firstLabel.dispatchEvent(pointerEvent('pointerdown', { clientX: 40, clientY: 20 }));
        vi.advanceTimersByTime(320);
        window.dispatchEvent(pointerEvent('pointermove', { clientX: 40, clientY: 60 }));
        window.dispatchEvent(pointerEvent('pointerup', { clientX: 40, clientY: 60 }));
      });

      const orderedNames = [...list.querySelectorAll('.tag-name')].map((el) => el.textContent);
      expect(orderedNames).toEqual(['best quality', 'masterpiece', 'detailed background']);
      for (const spy of animateSpies) {
        expect(spy).not.toHaveBeenCalled();
      }
    } finally {
      Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: originalMatchMedia });
    }
  });

  it('タッチシーケンス開始前から non-passive な touchmove を登録し、待機中はスクロールを妨げず長押し成立後のみ preventDefault する', async () => {
    await act(async () => root.render(<Harness />));
    const list = container.querySelector<HTMLUListElement>('.tag-list')!;
    setupRowRects(list, 40);

    const firstLabel = list.children[0]!.querySelector<HTMLElement>('.tag-check')!;

    // 長押し開始前・待機中は touchmove を preventDefault しない
    await act(async () => {
      firstLabel.dispatchEvent(pointerEvent('pointerdown', { clientX: 40, clientY: 20 }));
    });
    const waitingTouchMove = new Event('touchmove', { bubbles: true, cancelable: true });
    list.dispatchEvent(waitingTouchMove);
    expect(waitingTouchMove.defaultPrevented).toBe(false);

    // 320ms 経過で長押し成立 → touchmove を preventDefault する
    await act(async () => {
      vi.advanceTimersByTime(320);
    });
    const activeTouchMove = new Event('touchmove', { bubbles: true, cancelable: true });
    list.dispatchEvent(activeTouchMove);
    expect(activeTouchMove.defaultPrevented).toBe(true);

    // ドロップ後は再び preventDefault しない
    await act(async () => {
      window.dispatchEvent(pointerEvent('pointerup', { clientX: 40, clientY: 20 }));
    });
    const afterTouchMove = new Event('touchmove', { bubbles: true, cancelable: true });
    list.dispatchEvent(afterTouchMove);
    expect(afterTouchMove.defaultPrevented).toBe(false);
  });
});
