import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

const FLIP_DURATION_MS = 210;
const FLIP_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

/**
 * リスト項目の並び替えを FLIP（First, Last, Invert, Play）で滑らかにアニメーションする。
 * 順序変更の直前に `capture()` を呼び、`orderSignature` の変化時に差分を `transform` で補間する。
 * 進行中のアニメーションは新しい入れ替え時に即座にキャンセルし、最終状態の整合を保つ。
 */
export function useFlipList(
  listRef: RefObject<HTMLUListElement | null>,
  orderSignature: string,
  skipKey: string | null = null,
) {
  const prevTopsRef = useRef<Map<string, number> | null>(null);
  const animationsRef = useRef<Map<string, Animation>>(new Map());

  const cancelAll = useCallback(() => {
    for (const anim of animationsRef.current.values()) {
      anim.cancel();
    }
    animationsRef.current.clear();
  }, []);

  useEffect(() => cancelAll, [cancelAll]);

  const capture = useCallback(() => {
    const list = listRef.current;
    if (!list || prefersReducedMotion()) {
      prevTopsRef.current = null;
      return;
    }
    const tops = new Map<string, number>();
    for (const child of Array.from(list.children)) {
      if (!(child instanceof HTMLElement)) continue;
      const key = child.dataset.tagRowKey;
      if (!key) continue;
      tops.set(key, child.getBoundingClientRect().top);
    }
    prevTopsRef.current = tops;
  }, [listRef]);

  useLayoutEffect(() => {
    const prevTops = prevTopsRef.current;
    prevTopsRef.current = null;
    if (!prevTops || prevTops.size === 0 || prefersReducedMotion()) return;

    const list = listRef.current;
    if (!list) return;

    for (const child of Array.from(list.children)) {
      if (!(child instanceof HTMLElement)) continue;
      const key = child.dataset.tagRowKey;
      if (!key || key === skipKey) continue;
      const prevTop = prevTops.get(key);
      if (prevTop === undefined) continue;

      const existing = animationsRef.current.get(key);
      if (existing) {
        existing.cancel();
        animationsRef.current.delete(key);
      }

      const nextTop = child.getBoundingClientRect().top;
      const deltaY = prevTop - nextTop;
      if (Math.abs(deltaY) < 0.5 || typeof child.animate !== 'function') continue;

      const anim = child.animate(
        [
          { transform: `translate3d(0, ${deltaY}px, 0)` },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        {
          duration: FLIP_DURATION_MS,
          easing: FLIP_EASING,
        },
      );
      animationsRef.current.set(key, anim);
      const release = () => {
        if (animationsRef.current.get(key) === anim) {
          animationsRef.current.delete(key);
        }
      };
      anim.onfinish = release;
      anim.oncancel = release;
    }
  }, [listRef, orderSignature, skipKey]);

  return { capture };
}
