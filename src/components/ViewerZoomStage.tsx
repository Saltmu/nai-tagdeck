import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { CloseIcon } from './icons';

interface View {
  s: number;
  x: number;
  y: number;
}

export interface ViewerStageView {
  scale: number;
  x: number;
  y: number;
}

export interface ViewerZoomStageHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  reset: () => void;
}

export interface NormalizedZoomView {
  s: number;
  nx: number;
  ny: number;
}

const DEFAULT_MIN_SCALE = 1;
const MAX_SCALE = 8;
const ZOOM_STEP = 1.25;
const FIT: View = { s: 1, x: 0, y: 0 };
export const FIT_NORMALIZED_VIEW: NormalizedZoomView = { s: 1, nx: 0, ny: 0 };

const clampStandardView = (v: View, w: number, h: number, minScale: number): View => {
  const s = Math.min(MAX_SCALE, Math.max(minScale, v.s));
  const mx = Math.max(0, ((s - 1) * w) / 2);
  const my = Math.max(0, ((s - 1) * h) / 2);
  return { s, x: Math.min(mx, Math.max(-mx, v.x)), y: Math.min(my, Math.max(-my, v.y)) };
};

const clampFreePanView = (
  v: View,
  stageW: number,
  stageH: number,
  imageW: number,
  imageH: number,
  minScale: number,
): View => {
  const s = Math.min(MAX_SCALE, Math.max(minScale, v.s));
  if (stageW <= 0 || stageH <= 0) {
    return { s, x: 0, y: 0 };
  }
  const fitScale = imageW > 0 && imageH > 0 ? Math.min(stageW / imageW, stageH / imageH) : 0;
  const displayW = fitScale > 0 ? imageW * fitScale * s : stageW * s;
  const displayH = fitScale > 0 ? imageH * fitScale * s : stageH * s;
  // インペイントと同様に、等倍・縮小・拡大のいずれでも画像の四隅を画面中央まで動かせる範囲にクランプする
  const maxX = displayW / 2;
  const maxY = displayH / 2;
  return {
    s,
    x: Math.min(maxX, Math.max(-maxX, v.x)),
    y: Math.min(maxY, Math.max(-maxY, v.y)),
  };
};

const toNormalized = (v: View, w: number, h: number): NormalizedZoomView => {
  const s = Math.min(MAX_SCALE, Math.max(DEFAULT_MIN_SCALE, v.s));
  const mx = ((s - 1) * w) / 2;
  const my = ((s - 1) * h) / 2;
  const nx = mx > 0 ? Math.min(1, Math.max(-1, v.x / mx)) : 0;
  const ny = my > 0 ? Math.min(1, Math.max(-1, v.y / my)) : 0;
  return { s, nx, ny };
};

const fromNormalized = (nv: NormalizedZoomView, w: number, h: number): View => {
  const s = Math.min(MAX_SCALE, Math.max(DEFAULT_MIN_SCALE, nv.s));
  const mx = ((s - 1) * w) / 2;
  const my = ((s - 1) * h) / 2;
  return {
    s,
    x: Math.min(mx, Math.max(-mx, nv.nx * mx)),
    y: Math.min(my, Math.max(-my, nv.ny * my)),
  };
};

// 固定サイズの枠の中で画像をピンチ・ホイール・ダブルタップで拡大縮小し、ドラッグで動かす
const EDGE_ZONE = 0.15; // 左右端のこの割合をタップすると前後の画像へ（freePan=false のとき）
const SWIPE_MIN = 50;
const DRAG_THRESHOLD = 4;
const isUnitScale = (scale: number) => Math.abs(scale - 1) <= 0.01;

interface StageProps {
  src: string;
  alt: string;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onClose?: () => void;
  showClose?: boolean;
  showZoomReset?: boolean;
  minScale?: number;
  imageWidth?: number;
  imageHeight?: number;
  freePan?: boolean;
  syncView?: NormalizedZoomView;
  onSyncViewChange?: (view: NormalizedZoomView) => void;
  onViewChange?: (view: ViewerStageView) => void;
  onPanningChange?: (panning: boolean) => void;
  onSingleTap?: () => void;
  stageHandleRef?: RefObject<ViewerZoomStageHandle | null>;
}

export function ViewerZoomStage({
  src,
  alt,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onClose,
  showClose = true,
  showZoomReset = true,
  minScale = DEFAULT_MIN_SCALE,
  imageWidth = 0,
  imageHeight = 0,
  freePan = false,
  syncView,
  onSyncViewChange,
  onViewChange,
  onPanningChange,
  onSingleTap,
  stageHandleRef,
}: StageProps) {
  const stage = useRef<HTMLDivElement>(null);
  const start = useRef({ x: 0, y: 0 });
  const multi = useRef(false);
  const [internalView, setInternalView] = useState<View>(FIT);
  const isControlled = syncView !== undefined;
  const view: View = isControlled
    ? fromNormalized(syncView, stage.current?.clientWidth ?? 0, stage.current?.clientHeight ?? 0)
    : internalView;
  const viewRef = useRef(view);
  viewRef.current = view;
  const onSyncViewChangeRef = useRef(onSyncViewChange);
  onSyncViewChangeRef.current = onSyncViewChange;
  const onViewChangeRef = useRef(onViewChange);
  onViewChangeRef.current = onViewChange;
  const onPanningChangeRef = useRef(onPanningChange);
  onPanningChangeRef.current = onPanningChange;
  const isControlledRef = useRef(isControlled);
  isControlledRef.current = isControlled;
  const configRef = useRef({ minScale, imageWidth, imageHeight, freePan });
  configRef.current = { minScale, imageWidth, imageHeight, freePan };
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const lastTap = useRef(0);
  const moved = useRef(false);
  const panningRef = useRef(false);

  const setPanning = (next: boolean) => {
    if (panningRef.current === next) return;
    panningRef.current = next;
    onPanningChangeRef.current?.(next);
  };

  const clampForStage = (v: View, w: number, h: number): View => {
    const cfg = configRef.current;
    if (cfg.freePan) {
      return clampFreePanView(v, w, h, cfg.imageWidth, cfg.imageHeight, cfg.minScale);
    }
    return clampStandardView(v, w, h, cfg.minScale);
  };

  const applyView = (next: View) => {
    const el = stage.current;
    const w = el?.clientWidth ?? 0;
    const h = el?.clientHeight ?? 0;
    if (isControlledRef.current) {
      onSyncViewChangeRef.current?.(toNormalized(next, w, h));
    } else {
      setInternalView(next);
      onSyncViewChangeRef.current?.(toNormalized(next, w, h));
    }
    onViewChangeRef.current?.({ scale: next.s, x: next.x, y: next.y });
  };

  useEffect(() => {
    if (!isControlledRef.current) {
      setInternalView(FIT);
      onViewChangeRef.current?.({ scale: FIT.s, x: FIT.x, y: FIT.y });
    }
  }, [src]);

  useEffect(
    () => () => {
      if (panningRef.current) {
        panningRef.current = false;
        onPanningChangeRef.current?.(false);
      }
    },
    [],
  );

  // cx, cy: 枠の中心を原点にした拡大の基準点
  const zoomAt = (ns: number, cx: number, cy: number) => {
    const el = stage.current;
    const w = el?.clientWidth ?? 0;
    const h = el?.clientHeight ?? 0;
    const v = viewRef.current;
    const s = Math.min(MAX_SCALE, Math.max(configRef.current.minScale, ns));
    const k = s / v.s;
    applyView(clampForStage({ s, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }, w, h));
  };

  useImperativeHandle(stageHandleRef, () => ({
    zoomIn: () => zoomAt(viewRef.current.s * ZOOM_STEP, 0, 0),
    zoomOut: () => zoomAt(viewRef.current.s / ZOOM_STEP, 0, 0),
    reset: () => applyView(FIT),
  }));

  const center = (clientX: number, clientY: number) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: clientX - r.left - r.width / 2, y: clientY - r.top - r.height / 2 };
  };

  // center と zoomAt は描画ごとに作り直すが、中身は ref の最新値だけを読む。
  // 依存に入れるとホイールのリスナーが毎描画で付け替わる。
  // biome-ignore lint/correctness/useExhaustiveDependencies(center): ref の最新値を読む
  // biome-ignore lint/correctness/useExhaustiveDependencies(zoomAt): ref の最新値を読む
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const c = center(e.clientX, e.clientY);
      zoomAt(viewRef.current.s * Math.exp(-e.deltaY * 0.0015), c.x, c.y);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 既に離されたポインタなどは無視
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) {
      moved.current = false;
      multi.current = false;
      start.current = { x: e.clientX, y: e.clientY };
    } else multi.current = true;
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const el = e.currentTarget;
    const next = { x: e.clientX, y: e.clientY };
    if (pointers.current.size === 1) {
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const exceeded = Math.hypot(next.x - start.current.x, next.y - start.current.y) > DRAG_THRESHOLD;
      const v = viewRef.current;
      if (configRef.current.freePan) {
        if (isUnitScale(v.s)) {
          // 等倍（100%）時は左右スワイプによる画像切替を優先し、ドラッグでのパンを行わない
          if (!moved.current && exceeded) {
            moved.current = true;
          }
        } else {
          if (!moved.current && exceeded) {
            moved.current = true;
            setPanning(true);
          }
          if (moved.current) {
            applyView(clampForStage({ ...v, x: v.x + dx, y: v.y + dy }, el.clientWidth, el.clientHeight));
          }
        }
      } else {
        if (dx || dy) moved.current = true;
        applyView(clampForStage({ ...v, x: v.x + dx, y: v.y + dy }, el.clientWidth, el.clientHeight));
      }
    } else if (pointers.current.size === 2) {
      moved.current = true;
      if (configRef.current.freePan) setPanning(true);
      const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)![1];
      const before = Math.hypot(prev.x - other.x, prev.y - other.y);
      const after = Math.hypot(next.x - other.x, next.y - other.y);
      const prevMidX = (prev.x + other.x) / 2;
      const prevMidY = (prev.y + other.y) / 2;
      const nextMidX = (next.x + other.x) / 2;
      const nextMidY = (next.y + other.y) / 2;
      const panDx = nextMidX - prevMidX;
      const panDy = nextMidY - prevMidY;
      if (before > 0) {
        const c = center(nextMidX, nextMidY);
        const v = viewRef.current;
        const s = Math.min(MAX_SCALE, Math.max(configRef.current.minScale, v.s * (after / before)));
        const k = s / v.s;
        applyView(
          clampForStage(
            {
              s,
              x: c.x - (c.x - (v.x + panDx)) * k,
              y: c.y - (c.y - (v.y + panDy)) * k,
            },
            el.clientWidth,
            el.clientHeight,
          ),
        );
      }
    }
    pointers.current.set(e.pointerId, next);
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(e.pointerId)) return;
    if (pointers.current.size > 0) return;
    const wasPanning = panningRef.current;
    setPanning(false);
    const zoomed = !isUnitScale(viewRef.current.s);
    if (moved.current) {
      // 等倍（100%）時の単一ポインタ横スワイプで前後の画像へ
      const dx = e.clientX - start.current.x;
      const dy = e.clientY - start.current.y;
      if (
        e.type === 'pointerup' &&
        !zoomed &&
        !wasPanning &&
        !multi.current &&
        Math.abs(dx) >= SWIPE_MIN &&
        Math.abs(dx) > Math.abs(dy) * 1.5
      ) {
        if (dx < 0 && hasNext) onNext();
        else if (dx > 0 && hasPrev) onPrev();
      }
      return;
    }
    if (e.type !== 'pointerup') return;
    // freePan=false のときのみ等倍表示で左右の端をタップ = 前後の画像へ
    if (!configRef.current.freePan && !zoomed && (hasPrev || hasNext)) {
      const r = e.currentTarget.getBoundingClientRect();
      const rel = (e.clientX - r.left) / r.width;
      if (rel < EDGE_ZONE) {
        lastTap.current = 0;
        if (hasPrev) onPrev();
        return;
      }
      if (rel > 1 - EDGE_ZONE) {
        lastTap.current = 0;
        if (hasNext) onNext();
        return;
      }
    }
    // 動かさずに離した = タップ。素早く2回でズーム切り替え
    const now = Date.now();
    if (now - lastTap.current < 300) {
      lastTap.current = 0;
      if (zoomed) applyView(FIT);
      else {
        const c = center(e.clientX, e.clientY);
        zoomAt(2.5, c.x, c.y);
      }
    } else {
      lastTap.current = now;
      if (configRef.current.freePan || !zoomed) onSingleTap?.();
    }
  };

  return (
    <div
      ref={stage}
      className="viewer-stage"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <img
        src={src}
        alt={alt}
        className="viewer-img"
        draggable={false}
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}
      />
      {showClose && onClose && (
        <button
          type="button"
          className="viewer-close"
          aria-label="閉じる"
          title="閉じる"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      )}
      {showZoomReset && Math.abs(view.s - 1) > 0.01 && (
        <button
          type="button"
          className="btn viewer-zoom-reset"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => applyView(FIT)}
        >
          {Math.round(view.s * 100)}% 元に戻す
        </button>
      )}
    </div>
  );
}
