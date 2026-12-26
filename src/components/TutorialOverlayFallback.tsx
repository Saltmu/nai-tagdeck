import { useEffect, useRef } from 'react';
import { isImeComposing } from '../lib/browser';

function useEscapeClose(onClose: () => void) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || isImeComposing(e)) return;
      if (document.querySelector('dialog[open]')) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
}

interface LoadingProps {
  onClose: () => void;
}

/**
 * 練習データやチュートリアル UI チャンクの読み込み中に表示する軽量オーバーレイ。
 * 遅延読み込みせず初期バンドルに含めることで、開始直後から状態表示と終了操作を可能にする。
 */
export function TutorialOverlayLoading({ onClose }: LoadingProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  useEscapeClose(onClose);

  useEffect(() => {
    closeBtnRef.current?.focus();
  }, []);

  return (
    <div
      className="tutorial-overlay-root"
      role="dialog"
      aria-modal="false"
      aria-label="インタラクティブチュートリアル"
      aria-busy="true"
    >
      <div className="tutorial-neon-mask tutorial-neon-mask-full" />
      <div className="tutorial-neon-bar" role="region" aria-label="チュートリアル進行バー">
        <span className="tutorial-neon-badge">NEON GUIDE・練習モード（データ保存なし）</span>
        <button
          ref={closeBtnRef}
          type="button"
          className="btn btn-small tutorial-neon-btn"
          onClick={onClose}
        >
          終了
        </button>
      </div>
      <aside className="tutorial-neon-popover is-docked" role="status" aria-live="polite">
        <h2 className="tutorial-neon-title">チュートリアルを準備しています…</h2>
        <p className="tutorial-neon-subtitle">
          練習用の見本データと画像を読み込んでいます。中止する場合は「終了」を押してください。
        </p>
        <div className="tutorial-neon-actions">
          <button type="button" className="btn btn-small" onClick={onClose}>
            終了
          </button>
        </div>
      </aside>
    </div>
  );
}

interface ErrorProps {
  message: string;
  onClose: () => void;
  onRetry?: () => void;
  onReload?: () => void;
}

/**
 * 練習データ取得や UI チャンク読み込みに失敗したときの復旧用オーバーレイ。
 * 終了して通常画面（必要な場合は初回案内）へ戻れるようにし、行き止まりを防ぐ。
 */
export function TutorialOverlayError({ message, onClose, onRetry, onReload }: ErrorProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  useEscapeClose(onClose);

  useEffect(() => {
    closeBtnRef.current?.focus();
  }, []);

  return (
    <div
      className="tutorial-overlay-root"
      role="dialog"
      aria-modal="false"
      aria-label="インタラクティブチュートリアル"
    >
      <div className="tutorial-neon-mask tutorial-neon-mask-full" />
      <div className="tutorial-neon-bar" role="region" aria-label="チュートリアル進行バー">
        <span className="tutorial-neon-badge">NEON GUIDE・練習モード（データ保存なし）</span>
        <button
          ref={closeBtnRef}
          type="button"
          className="btn btn-small tutorial-neon-btn"
          onClick={onClose}
        >
          終了
        </button>
      </div>
      <aside className="tutorial-neon-popover is-docked" role="alert">
        <h2 className="tutorial-neon-title">{message}</h2>
        <p className="tutorial-neon-subtitle">
          通信状況やアプリの更新を確認するか、「終了」を押して通常画面に戻ってください。
        </p>
        <div className="tutorial-neon-actions">
          <button type="button" className="btn btn-small" onClick={onClose}>
            終了
          </button>
          <div className="tutorial-neon-actions-right">
            {onRetry && (
              <button type="button" className="btn btn-primary btn-small" onClick={onRetry}>
                再試行
              </button>
            )}
            {onReload && (
              <button type="button" className="btn btn-primary btn-small" onClick={onReload}>
                ページを再読み込み
              </button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
