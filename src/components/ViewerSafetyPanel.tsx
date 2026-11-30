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
import {
  ANDROID_NSFW_CLASSES,
  classifyWithAndroidDetector,
  getCachedAndroidNsfwResult,
  type AndroidNsfwCheckResult,
  type AndroidNsfwClassName,
} from '../lib/nsfwDetectorAndroid';
import type { NsfwModelId } from '../types';

interface Props {
  image: GeneratedImage;
  enabled: boolean;
  model: NsfwModelId;
}

type AsyncState<T> =
  | { status: 'loading'; result: null }
  | { status: 'ready'; result: T }
  | { status: 'error'; result: null };

function classTone(cls: NsfwClassName): 'safe' | 'warn' | 'danger' {
  if (cls === 'Drawing' || cls === 'Neutral') return 'safe';
  if (cls === 'Sexy') return 'warn';
  return 'danger';
}

function androidClassTone(cls: AndroidNsfwClassName): 'safe' | 'danger' {
  return cls === 'nonnude' ? 'safe' : 'danger';
}

function formatPercent(probability: number): string {
  return `${(probability * 100).toFixed(1)}%`;
}

export function ViewerSafetyPanel({ image, enabled, model }: Props) {
  const [nsfwJsRetry, setNsfwJsRetry] = useState(0);
  const [androidRetry, setAndroidRetry] = useState(0);

  const [nsfwJsState, setNsfwJsState] = useState<AsyncState<NsfwCheckResult>>(() => {
    const cached = getCachedNsfwResult(image.id, model);
    return cached ? { status: 'ready', result: cached } : { status: 'loading', result: null };
  });

  const [androidState, setAndroidState] = useState<AsyncState<AndroidNsfwCheckResult>>(() => {
    const cached = getCachedAndroidNsfwResult(image.id);
    return cached ? { status: 'ready', result: cached } : { status: 'loading', result: null };
  });

  useEffect(() => {
    if (!enabled) return;

    const cached = getCachedNsfwResult(image.id, model);
    if (cached) {
      setNsfwJsState({ status: 'ready', result: cached });
      return;
    }

    let cancelled = false;
    setNsfwJsState({ status: 'loading', result: null });

    classifyGeneratedImage({ id: image.id, blob: image.blob }, model).then(
      (result) => {
        if (!cancelled) setNsfwJsState({ status: 'ready', result });
      },
      () => {
        if (!cancelled) setNsfwJsState({ status: 'error', result: null });
      },
    );

    return () => {
      cancelled = true;
    };
  }, [enabled, image.id, image.blob, model, nsfwJsRetry]);

  useEffect(() => {
    if (!enabled) return;

    const cached = getCachedAndroidNsfwResult(image.id);
    if (cached) {
      setAndroidState({ status: 'ready', result: cached });
      return;
    }

    let cancelled = false;
    setAndroidState({ status: 'loading', result: null });

    classifyWithAndroidDetector({ id: image.id, blob: image.blob }).then(
      (result) => {
        if (!cancelled) setAndroidState({ status: 'ready', result });
      },
      () => {
        if (!cancelled) setAndroidState({ status: 'error', result: null });
      },
    );

    return () => {
      cancelled = true;
    };
  }, [enabled, image.id, image.blob, androidRetry]);

  if (!enabled) return null;

  const modelMeta = getNsfwModelMeta(model);
  const nsfwJsLabel = nsfwJsState.result?.modelLabel ?? `nsfwjs · ${modelMeta.shortLabel}`;
  const androidLabel = androidState.result?.detectorLabel ?? 'nsfw-detector-android';

  const renderNsfwJsItem = (cls: NsfwClassName) => {
    const probability = nsfwJsState.result?.predictions[cls] ?? 0;
    const widthPct = nsfwJsState.status === 'ready' ? Math.min(100, Math.max(0, probability * 100)) : 0;
    const pctText = nsfwJsState.status === 'ready' ? formatPercent(probability) : '--%';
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

  const renderAndroidItem = (cls: AndroidNsfwClassName) => {
    const probability = androidState.result?.predictions[cls] ?? 0;
    const widthPct = androidState.status === 'ready' ? Math.min(100, Math.max(0, probability * 100)) : 0;
    const pctText = androidState.status === 'ready' ? formatPercent(probability) : '--%';
    return (
      <div key={cls} className={`viewer-safety-item is-${androidClassTone(cls)}`}>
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
      <div className="viewer-safety-section" data-detector="nsfwjs">
        <div className="viewer-safety-head">
          <span className="viewer-safety-title">
            健全性チェック
            <span className="viewer-safety-model">{nsfwJsLabel}</span>
          </span>
          {nsfwJsState.status === 'loading' && (
            <span className="viewer-safety-status" role="status" aria-live="polite">
              判定中…
            </span>
          )}
        </div>
        {nsfwJsState.status === 'error' ? (
          <div className="viewer-safety-error" role="alert">
            <span>判定できませんでした</span>
            <button type="button" className="btn btn-small" onClick={() => setNsfwJsRetry((n) => n + 1)}>
              再試行
            </button>
          </div>
        ) : (
          <div className={`viewer-safety-rows${nsfwJsState.status === 'loading' ? ' is-loading' : ''}`}>
            <div className="viewer-safety-row is-safe">{SAFE_CLASSES.map(renderNsfwJsItem)}</div>
            <div className="viewer-safety-row is-nsfw">{NSFW_CLASSES_ORDER.map(renderNsfwJsItem)}</div>
          </div>
        )}
      </div>

      <div className="viewer-safety-section viewer-safety-section-sub" data-detector="nsfw-detector-android">
        <div className="viewer-safety-head">
          <span className="viewer-safety-model">{androidLabel}</span>
          {androidState.status === 'loading' && (
            <span className="viewer-safety-status" role="status" aria-live="polite">
              判定中…
            </span>
          )}
        </div>
        {androidState.status === 'error' ? (
          <div className="viewer-safety-error" role="alert">
            <span>判定できませんでした</span>
            <button type="button" className="btn btn-small" onClick={() => setAndroidRetry((n) => n + 1)}>
              再試行
            </button>
          </div>
        ) : (
          <div className={`viewer-safety-rows${androidState.status === 'loading' ? ' is-loading' : ''}`}>
            <div className="viewer-safety-row is-binary">{ANDROID_NSFW_CLASSES.map(renderAndroidItem)}</div>
          </div>
        )}
      </div>
    </section>
  );
}
