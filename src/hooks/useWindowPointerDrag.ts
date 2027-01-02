import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

export interface PointerDragStartInfo {
  clientY: number;
}

interface Options {
  enabled: boolean;
  /** 0 または未指定なら即時ドラッグ開始。正の値（ms）なら長押し成立後にドラッグ開始。 */
  longPressDelay?: number;
  /** 長押し待機中にこの距離(px)以上動いたらスクロールとみなしてキャンセルする。 */
  moveTolerance?: number;
  /** 値が変わったとき進行中の待機・ドラッグを中断する（モード切替時など）。 */
  resetKey?: string | boolean;
  onStart?: (info: PointerDragStartInfo) => void;
  onMove: (clientY: number) => void;
  onEnd?: () => void;
}

/**
 * ドラッグ中に DOM が移動してポインターキャプチャが外れるケースに対応するため、
 * window リスナーでポインターの縦位置を追跡する。
 * `longPressDelay` を指定した場合は長押し成立後にドラッグを開始し、
 * 待機中の移動（スクロール意図）では自動的にキャンセルする。
 */
export function useWindowPointerDrag({
  enabled,
  longPressDelay = 0,
  moveTolerance = 8,
  resetKey,
  onStart,
  onMove,
  onEnd,
}: Options) {
  const [pressing, setPressing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const onStartRef = useRef(onStart);
  const onMoveRef = useRef(onMove);
  const onEndRef = useRef(onEnd);
  onStartRef.current = onStart;
  onMoveRef.current = onMove;
  onEndRef.current = onEnd;

  const cleanupRef = useRef<(() => void) | null>(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);

  const clearSuppressTimer = useCallback(() => {
    if (suppressTimerRef.current !== null) {
      window.clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      clearSuppressTimer();
    };
  }, [clearSuppressTimer]);

  useEffect(() => {
    if (!cleanupRef.current) return;
    if (!enabled) {
      cleanupRef.current();
    }
  }, [enabled]);

  useEffect(() => {
    if (resetKey === undefined) return;
    if (cleanupRef.current) {
      cleanupRef.current();
    }
  }, [resetKey]);

  const consumeSuppressedClick = useCallback(() => {
    if (!suppressClickRef.current) return false;
    suppressClickRef.current = false;
    clearSuppressTimer();
    return true;
  }, [clearSuppressTimer]);

  const startDrag = useCallback(
    (e: ReactPointerEvent) => {
      if (!enabled || e.button !== 0 || e.isPrimary === false) return;
      cleanupRef.current?.();

      const useLongPress = longPressDelay > 0;
      const startX = e.clientX;
      const startY = e.clientY;
      let latestY = startY;
      let active = !useLongPress;
      let timer: number | null = null;
      let blockTouchActive = false;

      const preventTouchScroll = (ev: TouchEvent) => {
        if (ev.cancelable) ev.preventDefault();
      };
      const preventContextMenu = (ev: Event) => {
        ev.preventDefault();
      };

      const activate = () => {
        active = true;
        setPressing(false);
        setDragging(true);
        if (useLongPress) {
          try {
            navigator.vibrate?.(10);
          } catch {
            // 非対応・制限環境では無視
          }
          blockTouchActive = true;
          window.addEventListener('touchmove', preventTouchScroll, { passive: false });
          window.addEventListener('contextmenu', preventContextMenu);
        }
        onStartRef.current?.({ clientY: latestY });
      };

      const cleanup = (notifyEnd = false, suppressClick = false) => {
        cleanupRef.current = null;
        if (timer !== null) {
          window.clearTimeout(timer);
          timer = null;
        }
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        if (blockTouchActive) {
          blockTouchActive = false;
          window.removeEventListener('touchmove', preventTouchScroll);
          window.removeEventListener('contextmenu', preventContextMenu);
        }
        const wasActive = active;
        active = false;
        setPressing(false);
        setDragging(false);
        if (wasActive && suppressClick) {
          suppressClickRef.current = true;
          clearSuppressTimer();
          suppressTimerRef.current = window.setTimeout(() => {
            suppressClickRef.current = false;
            suppressTimerRef.current = null;
          }, 0);
        }
        if (wasActive && notifyEnd) {
          onEndRef.current?.();
        }
      };

      const move = (ev: PointerEvent) => {
        latestY = ev.clientY;
        if (!active) {
          const dx = ev.clientX - startX;
          const dy = ev.clientY - startY;
          if (Math.hypot(dx, dy) > moveTolerance) {
            cleanup(false, false);
          }
          return;
        }
        onMoveRef.current(ev.clientY);
      };

      const end = () => {
        cleanup(true, useLongPress);
      };

      if (!useLongPress) {
        e.preventDefault();
        setDragging(true);
        onStartRef.current?.({ clientY: startY });
      } else {
        setPressing(true);
        timer = window.setTimeout(() => {
          timer = null;
          activate();
        }, longPressDelay);
      }

      cleanupRef.current = () => cleanup(true, false);
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    },
    [enabled, longPressDelay, moveTolerance, clearSuppressTimer],
  );

  return { pressing, dragging, startDrag, consumeSuppressedClick };
}
