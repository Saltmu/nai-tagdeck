import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import type { GeneratedImage } from '../hooks/useImages';
import { modeLabel, samplerLabel } from '../lib/generation';
import type { NsfwModelId } from '../types';
import { CheckIcon, CloseIcon, DownloadIcon, LockIcon, MoreIcon, NextIcon, PinIcon, PrevIcon, TrashIcon } from './icons';
import { ViewerPromptDetails } from './ViewerPromptDetails';
import { ViewerSafetyPanel } from './ViewerSafetyPanel';
import { ViewerZoomStage, type ViewerStageView, type ViewerZoomStageHandle } from './ViewerZoomStage';

interface Props {
  image: GeneratedImage;
  index?: number;
  total?: number;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onRemove: () => void;
  onUseSeed: (seed: number) => void;
  onDownload: () => void;
  onTogglePin: () => void;
  onImportPrompt?: () => void;
  onUseAsReference?: () => void;
  onInpaint?: () => void;
  onOpenDisclaimer?: () => void;
  nsfwCheckEnabled?: boolean;
  nsfwModel?: NsfwModelId;
}

const VIEWER_STATE = 'naiTagdeckViewer';
const isViewerState = (state: unknown) =>
  typeof state === 'object' && state !== null && (state as Record<string, unknown>)[VIEWER_STATE] === true;

const REMOVE_ARM_MS = 1000;
const COPY_MS = 1500;
const VIEWER_MIN_SCALE = 0.5;
const VIEWER_MAX_SCALE = 8;
const INITIAL_VIEW: ViewerStageView = { scale: 1, x: 0, y: 0 };

export { imageFileName } from '../lib/imageFileName';

export function ImageViewer({
  image,
  index,
  total,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onClose,
  onRemove,
  onUseSeed,
  onDownload,
  onTogglePin,
  onImportPrompt,
  onUseAsReference,
  onInpaint,
  onOpenDisclaimer,
  nsfwCheckEnabled = true,
  nsfwModel = 'MobileNetV2',
}: Props) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const zoomHandleRef = useRef<ViewerZoomStageHandle | null>(null);
  const topRightRef = useRef<HTMLDivElement>(null);

  const [seedApplied, setSeedApplied] = useState(false);
  // 削除は1回目で確認状態にし、2回目で実行する。連打で消えないよう、確認状態になってから
  // REMOVE_ARM_MS の間は押せない。押せるようになってからしばらく押さなければ元に戻す
  const [removeArmed, setRemoveArmed] = useState(false);
  const [removeReady, setRemoveReady] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [uiHidden, setUiHidden] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [zoomView, setZoomView] = useState<ViewerStageView>(INITIAL_VIEW);

  useEffect(() => {
    setSeedApplied(false);
    setRemoveArmed(false);
    setMoreOpen(false);
  }, [image.id]);

  useEffect(() => {
    setRemoveReady(false);
    if (!removeArmed) return;
    const ready = setTimeout(() => setRemoveReady(true), REMOVE_ARM_MS);
    const reset = setTimeout(() => setRemoveArmed(false), REMOVE_ARM_MS + 3000);
    return () => {
      clearTimeout(ready);
      clearTimeout(reset);
    };
  }, [removeArmed]);

  useEffect(() => {
    if (!seedApplied) return;
    const t = setTimeout(() => setSeedApplied(false), COPY_MS);
    return () => clearTimeout(t);
  }, [seedApplied]);

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  // 三点リーダーメニュー外を押したときにメニューを閉じる
  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (topRightRef.current?.contains(e.target as Node)) return;
      setMoreOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [moreOpen]);

  // 拡大表示中にブラウザの「戻る」を押したら、ページを離れずに拡大表示だけを閉じる。
  // 開いたときに履歴を1つ積み、戻るで消えたら閉じる。ボタンなどで閉じたときは積んだ履歴を自分で戻す。
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    // StrictMode の再実行で二重に積まないよう、すでに積んであれば何もしない
    if (!isViewerState(window.history.state)) window.history.pushState({ [VIEWER_STATE]: true }, '');
    const onPopState = () => dialog.current?.close();
    window.addEventListener('popstate', onPopState);
    return () => {
      active.current = false;
      window.removeEventListener('popstate', onPopState);
      // StrictMode の仮のアンマウント直後は再マウントされているので、本当に閉じたときだけ戻す
      queueMicrotask(() => {
        if (!active.current && isViewerState(window.history.state)) window.history.back();
      });
    };
  }, []);

  const handleSingleTap = useCallback(() => {
    if (moreOpen) {
      setMoreOpen(false);
      return;
    }
    if (detailOpen) {
      setDetailOpen(false);
      return;
    }
    setUiHidden((prev) => !prev);
  }, [moreOpen, detailOpen]);

  const handleClose = () => {
    dialog.current?.close();
  };

  const handleOpenDisclaimer = onOpenDisclaimer
    ? () => {
        dialog.current?.close();
        onOpenDisclaimer();
      }
    : undefined;

  const isShifted = Math.abs(zoomView.scale - 1) > 0.01 || Math.abs(zoomView.x) > 1 || Math.abs(zoomView.y) > 1;
  const showIndex = index !== undefined && total !== undefined && index >= 0 && total > 0;

  return (
    <dialog
      ref={dialog}
      className="viewer"
      aria-label="画像の拡大表示"
      onClose={onClose}
      onCancel={(e) => {
        if (moreOpen) {
          e.preventDefault();
          setMoreOpen(false);
          return;
        }
        if (detailOpen) {
          e.preventDefault();
          setDetailOpen(false);
        }
      }}
      onClick={(e) => {
        // 画像の外側（背景）を押したら閉じる
        if (e.target === e.currentTarget) handleClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' && hasPrev) {
          e.preventDefault();
          onPrev();
        }
        if (e.key === 'ArrowRight' && hasNext) {
          e.preventDefault();
          onNext();
        }
      }}
    >
      <div className={`viewer-shell${uiHidden ? ' is-ui-hidden' : ''}${isPanning ? ' is-panning' : ''}`}>
        <ViewerZoomStage
          src={image.url}
          alt={`生成画像（シード ${image.seed}）`}
          hasPrev={hasPrev}
          hasNext={hasNext}
          onPrev={onPrev}
          onNext={onNext}
          showClose={false}
          showZoomReset={false}
          freePan
          minScale={VIEWER_MIN_SCALE}
          imageWidth={image.width}
          imageHeight={image.height}
          onViewChange={setZoomView}
          onPanningChange={setIsPanning}
          onSingleTap={handleSingleTap}
          stageHandleRef={zoomHandleRef}
        />

        <header className="viewer-overlay-top" onFocusCapture={() => setUiHidden(false)}>
          <div className="viewer-overlay-pill viewer-overlay-info">
            <button
              type="button"
              className="viewer-close-btn"
              aria-label="閉じる"
              title="閉じる"
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={handleClose}
            >
              <CloseIcon />
            </button>
            <div className="viewer-meta-inline">
              {showIndex && (
                <span className="viewer-meta-index">
                  {index + 1} / {total}
                </span>
              )}
              <span className="viewer-meta-seed">Seed {image.seed}</span>
              <span className="viewer-meta-size">
                {image.width}×{image.height}
              </span>
            </div>
          </div>

          <div className="viewer-top-right" ref={topRightRef}>
            <div className="viewer-overlay-pill viewer-overlay-actions">
              <button
                type="button"
                className="icon-btn viewer-overlay-icon-btn"
                aria-pressed={image.pinned}
                aria-label="ピン留め"
                title={image.pinned ? 'ピン留めを外す' : 'ピン留め（上限超過時に後から削除・ZIP保存対象）'}
                onClick={onTogglePin}
              >
                <PinIcon filled={image.pinned} />
              </button>
              <button
                type="button"
                className={`icon-btn viewer-overlay-icon-btn${image.downloaded ? ' is-downloaded' : ''}`}
                onClick={onDownload}
                aria-label={image.downloaded ? 'PNGを再ダウンロード（DL操作済み）' : 'PNGをダウンロード'}
                title={image.downloaded ? 'PNGを再ダウンロード（DL操作済み）' : 'PNGをダウンロード'}
              >
                <DownloadIcon />
              </button>
              {removeArmed ? (
                <button
                  type="button"
                  className={`viewer-remove-confirm${removeReady ? ' is-ready' : ''}`}
                  // disabled にするとフォーカスが外れて確認状態が解けるため、aria-disabled で押下だけ無視する
                  aria-disabled={!removeReady}
                  onClick={() => {
                    if (removeReady) onRemove();
                  }}
                  onBlur={() => setRemoveArmed(false)}
                  autoFocus
                  aria-label="もう一度押すと削除"
                  title="もう一度押すと削除"
                  style={{ '--arm-ms': `${REMOVE_ARM_MS}ms` } as CSSProperties}
                >
                  <span>削除</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="icon-btn viewer-overlay-icon-btn icon-btn-danger"
                  onClick={() => setRemoveArmed(true)}
                  aria-label="削除"
                  title="削除"
                >
                  <TrashIcon />
                </button>
              )}
              <button
                type="button"
                className="icon-btn viewer-overlay-icon-btn"
                aria-haspopup="menu"
                aria-expanded={moreOpen}
                aria-controls={moreOpen ? `${id}-more-menu` : undefined}
                aria-pressed={moreOpen}
                aria-label="その他の操作"
                title="その他の操作"
                onClick={() => setMoreOpen((prev) => !prev)}
              >
                <MoreIcon />
              </button>
              <span className="visually-hidden" role="status" aria-live="polite">
                {removeArmed && removeReady ? '削除の準備ができました。もう一度押すと削除します' : ''}
              </span>
            </div>

            {moreOpen && (
              <div id={`${id}-more-menu`} className="viewer-more-menu" role="menu" aria-label="画像アクション">
                <button
                  type="button"
                  role="menuitem"
                  className="viewer-menu-item viewer-seed-apply"
                  aria-label={seedApplied ? '設定済み' : 'このシードを次の生成で使う'}
                  title={seedApplied ? '設定済み' : `シード ${image.seed} を次の生成で使う`}
                  onClick={() => {
                    onUseSeed(image.seed);
                    setSeedApplied(true);
                  }}
                >
                  {seedApplied ? <CheckIcon /> : <LockIcon />}
                  <span>{seedApplied ? '設定済み' : 'シードを次に使う'}</span>
                </button>
                {onImportPrompt && (
                  <button
                    type="button"
                    role="menuitem"
                    className="viewer-menu-item"
                    onClick={() => {
                      setMoreOpen(false);
                      onImportPrompt();
                    }}
                  >
                    プロンプトを読み込む
                  </button>
                )}
                {onUseAsReference && (
                  <button
                    type="button"
                    role="menuitem"
                    className="viewer-menu-item"
                    onClick={() => {
                      setMoreOpen(false);
                      onUseAsReference();
                    }}
                  >
                    参照に使う
                  </button>
                )}
                {onInpaint && (
                  <button
                    type="button"
                    role="menuitem"
                    className="viewer-menu-item"
                    onClick={() => {
                      setMoreOpen(false);
                      onInpaint();
                    }}
                  >
                    インペイント
                  </button>
                )}
                <div className="viewer-menu-divider" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className={`viewer-menu-item${detailOpen ? ' is-active' : ''}`}
                  aria-expanded={detailOpen}
                  aria-controls={`${id}-details`}
                  onClick={() => {
                    setDetailOpen((prev) => !prev);
                    setMoreOpen(false);
                  }}
                >
                  詳細（パラメータ・プロンプト）
                </button>
              </div>
            )}
          </div>
        </header>

        <div className="viewer-nav-layer" aria-label="画像移動" onFocusCapture={() => setUiHidden(false)}>
          <button
            type="button"
            className="viewer-nav-btn"
            disabled={!hasPrev}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={onPrev}
            aria-label="新しい画像へ"
            title="新しい画像へ（←）"
          >
            <PrevIcon />
          </button>
          <button
            type="button"
            className="viewer-nav-btn"
            disabled={!hasNext}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={onNext}
            aria-label="古い画像へ"
            title="古い画像へ（→）"
          >
            <NextIcon />
          </button>
        </div>

        <div className="viewer-overlay-bottom" onFocusCapture={() => setUiHidden(false)}>
          {detailOpen && (
            <section
              id={`${id}-details`}
              className="viewer-detail-popover"
              tabIndex={0}
              aria-label="生成画像の詳細"
            >
              <div className="viewer-detail-head">
                <h3 className="viewer-detail-title">パラメータ・プロンプト</h3>
                <button
                  type="button"
                  className="icon-btn viewer-overlay-icon-btn"
                  aria-label="詳細を閉じる"
                  onClick={() => setDetailOpen(false)}
                >
                  <CloseIcon />
                </button>
              </div>
              <details className="viewer-params" open>
                <summary>パラメータ</summary>
                <dl className="viewer-meta">
                  <div>
                    <dt>シード</dt>
                    <dd>{image.seed}</dd>
                  </div>
                  <div>
                    <dt>サイズ</dt>
                    <dd>
                      {image.width}×{image.height}
                    </dd>
                  </div>
                  <div>
                    <dt>生成</dt>
                    <dd>{new Date(image.createdAt).toLocaleTimeString()}</dd>
                  </div>
                  {image.params && (
                    <>
                      <div>
                        <dt>モード</dt>
                        <dd>{modeLabel(image.params.mode)}</dd>
                      </div>
                      <div>
                        <dt>ステップ</dt>
                        <dd>{image.params.steps}</dd>
                      </div>
                      <div>
                        <dt>スケール</dt>
                        <dd>{image.params.scale}</dd>
                      </div>
                      <div>
                        <dt>サンプラー</dt>
                        <dd>{samplerLabel(image.params.sampler)}</dd>
                      </div>
                      <div>
                        <dt>ノイズスケジュール</dt>
                        <dd>{image.params.noiseSchedule}</dd>
                      </div>
                      <div>
                        <dt>CFG リスケール</dt>
                        <dd>{image.params.cfgRescale}</dd>
                      </div>
                      <div>
                        <dt>ダイナミックしきい値</dt>
                        <dd>{image.params.dynamicThresholding ? 'オン' : 'オフ'}</dd>
                      </div>
                    </>
                  )}
                </dl>
              </details>
              <ViewerPromptDetails image={image} getCopyContainer={() => dialog.current} />
            </section>
          )}

          {!detailOpen && (
            <ViewerSafetyPanel
              image={image}
              enabled={nsfwCheckEnabled}
              model={nsfwModel}
              collapsible
              onOpenDisclaimer={handleOpenDisclaimer}
            />
          )}

          <div className="viewer-overlay-pill viewer-bottom-bar" role="toolbar" aria-label="拡大縮小">
            <div className="viewer-zoom-group" role="group" aria-label="拡大縮小">
              <button
                type="button"
                className="btn btn-small viewer-zoom-step"
                disabled={zoomView.scale <= VIEWER_MIN_SCALE + 0.001}
                aria-label="縮小"
                title="縮小"
                onClick={() => zoomHandleRef.current?.zoomOut()}
              >
                −
              </button>
              <button
                type="button"
                className={`btn btn-small viewer-zoom-reset-btn${isShifted ? ' is-shifted' : ''}`}
                aria-label="拡大率を 100% に戻す"
                title="100%・中央に戻す"
                onClick={() => zoomHandleRef.current?.reset()}
              >
                {Math.round(zoomView.scale * 100)}%
              </button>
              <button
                type="button"
                className="btn btn-small viewer-zoom-step"
                disabled={zoomView.scale >= VIEWER_MAX_SCALE - 0.001}
                aria-label="拡大"
                title="拡大"
                onClick={() => zoomHandleRef.current?.zoomIn()}
              >
                +
              </button>
            </div>
          </div>
        </div>

        <div className="viewer-ui-hidden-hint" aria-hidden="true">
          画面をタップするとUIを再表示
        </div>
      </div>
    </dialog>
  );
}
