import { useEffect, useState } from 'react';
import type { GeneratedImage } from '../hooks/useImages';
import {
  classifyGeneratedImage,
  getCachedNsfwResult,
  getNsfwModelMeta,
  NSFW_CLASSES_ORDER,
  SAFE_CLASSES,
  type NsfwCheckResult,
  type NsfwClassName,
} from '../lib/nsfwCheck';
import type { NsfwModelId } from '../types';

interface Props {
  image: GeneratedImage;
  enabled: boolean;
  model: NsfwModelId;
}

type PanelState =
  | { status: 'loading'; result: null }
  | { status: 'ready'; result: NsfwCheckResult }
  | { status: 'error'; result: null };

function classTone(cls: NsfwClassName): 'safe' | 'warn' | 'danger' {
  if (cls === 'Drawing' || cls === 'Neutral') return 'safe';
  if (cls === 'Sexy') return 'warn';
  return 'danger';
}

function formatPercent(probability: number): string {
  return `${(probability * 100).toFixed(1)}%`;
}

export function ViewerSafetyPanel({ image, enabled, model }: Props) {
  const [retrySeq, setRetrySeq] = useState(0);
  const [state, setState] = useState<PanelState>(() => {
    const cached = getCachedNsfwResult(image.id, model);
    return cached ? { status: 'ready', result: cached } : { status: 'loading', result: null };
  });

  useEffect(() => {
    if (!enabled) return;

    const cached = getCachedNsfwResult(image.id, model);
    if (cached) {
      setState({ status: 'ready', result: cached });
      return;
    }

    let cancelled = false;
    setState({ status: 'loading', result: null });

    classifyGeneratedImage({ id: image.id, blob: image.blob }, model).then(
      (result) => {
        if (!cancelled) setState({ status: 'ready', result });
      },
      () => {
        if (!cancelled) setState({ status: 'error', result: null });
      },
    );

    return () => {
      cancelled = true;
    };
  }, [enabled, image.id, image.blob, model, retrySeq]);

  if (!enabled) return null;

  const modelMeta = getNsfwModelMeta(model);
  const modelLabel = state.result?.modelLabel ?? `nsfwjs · ${modelMeta.shortLabel}`;

  const renderItem = (cls: NsfwClassName) => {
    const probability = state.result?.predictions[cls] ?? 0;
    const widthPct = state.status === 'ready' ? Math.min(100, Math.max(0, probability * 100)) : 0;
    const pctText = state.status === 'ready' ? formatPercent(probability) : '--%';
    return (
      <div key={cls} className={`viewer-safety-item is-${classTone(cls)}`}>
        <div className="viewer-safety-item-head">
          <span className="viewer-safety-label">{cls}</span>
          <span className="viewer-safety-pct">{pctText}</span>
        </div>
        <div className="viewer-safety-bar" aria-hidden="true">
          <span className="viewer-safety-fill" style={{ width: `${widthPct}%` }} />
        </div>
      </div>
    );
  };

  return (
    <section className="viewer-safety" aria-label="健全性チェック">
      <div className="viewer-safety-head">
        <span className="viewer-safety-title">
          健全性チェック
          <span className="viewer-safety-model">{modelLabel}</span>
        </span>
        {state.status === 'loading' && (
          <span className="viewer-safety-status" role="status" aria-live="polite">
            判定中…
          </span>
        )}
      </div>
      {state.status === 'error' ? (
        <div className="viewer-safety-error" role="alert">
          <span>判定できませんでした</span>
          <button type="button" className="btn btn-small" onClick={() => setRetrySeq((n) => n + 1)}>
            再試行
          </button>
        </div>
      ) : (
        <div className={`viewer-safety-rows${state.status === 'loading' ? ' is-loading' : ''}`}>
          <div className="viewer-safety-row is-safe">{SAFE_CLASSES.map(renderItem)}</div>
          <div className="viewer-safety-row is-nsfw">{NSFW_CLASSES_ORDER.map(renderItem)}</div>
        </div>
      )}
    </section>
  );
}
