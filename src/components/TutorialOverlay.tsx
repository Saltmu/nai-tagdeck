import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  TUTORIAL_OVERLAY_STEPS,
  type TutorialOverlayStep,
} from '../hooks/useTutorialOverlay';
import type { CoachFeedback } from '../tutorial/tutorialData';
import { isImeComposing } from '../lib/browser';

interface Props {
  step: TutorialOverlayStep;
  stepIndex: number;
  totalSteps: number;
  showStepList: boolean;
  onToggleStepList: () => void;
  feedback: CoachFeedback | null;
  stepCompleted: boolean;
  onPrev: () => void;
  onNext: () => void;
  onSelectStep: (index: number) => void;
  onClose: () => void;
  onEditButtonClick?: () => void;
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface PopoverPlacement {
  floating: boolean;
  top: number;
  left: number;
  arrowLeft: number;
  placement: 'bottom' | 'top';
}

const PAD = 6;
const POPOVER_MAX_WIDTH = 360;
const EDGE = 12;
const ARROW_GAP = 14;
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function isTabbable(el: HTMLElement): boolean {
  if (el.closest('[hidden], [inert]')) return false;
  if (el.getAttribute('aria-disabled') === 'true') return false;
  if (el.tabIndex < 0) return false;
  return true;
}

function collectFocusable(root: Element | null): HTMLElement[] {
  if (!root) return [];
  const results: HTMLElement[] = [];
  if (root instanceof HTMLElement && root.matches(FOCUSABLE_SELECTOR) && isTabbable(root)) {
    results.push(root);
  }
  for (const el of root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)) {
    if (!isTabbable(el)) continue;
    results.push(el);
  }
  return results;
}

function getAllowedFocusables(overlayRoot: HTMLElement | null, step: TutorialOverlayStep): HTMLElement[] {
  const seen = new Set<HTMLElement>();
  const add = (elements: HTMLElement[]) => {
    for (const el of elements) seen.add(el);
  };
  if (step.id !== 'overview') {
    const target = findTargetElement(step.selectors);
    const scope =
      step.id === 'token-guide'
        ? (target?.closest('#token-section') ?? target)
        : step.id === 'generate'
          ? (target?.closest('.generate-bar') ?? target)
          : target;
    add(collectFocusable(scope));
  }
  add(collectFocusable(overlayRoot));
  return Array.from(seen);
}

function findTargetElement(selectors: readonly string[]): HTMLElement | null {
  for (const selector of selectors) {
    const el = document.querySelector<HTMLElement>(selector);
    if (el) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return el;
    }
  }
  // jsdom 等で寸法が 0 でも要素自体が存在すれば返す
  for (const selector of selectors) {
    const el = document.querySelector<HTMLElement>(selector);
    if (el) return el;
  }
  return null;
}

export function TutorialOverlay({
  step,
  stepIndex,
  totalSteps,
  showStepList,
  onToggleStepList,
  feedback,
  stepCompleted,
  onPrev,
  onNext,
  onSelectStep,
  onClose,
  onEditButtonClick,
}: Props) {
  const overlayRootRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLElement>(null);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [popoverPos, setPopoverPos] = useState<PopoverPlacement>({
    floating: false,
    top: 0,
    left: 0,
    arrowLeft: 32,
    placement: 'bottom',
  });

  const measure = useCallback(() => {
    const target = findTargetElement(step.selectors);
    if (!target) {
      setTargetRect(null);
      setPopoverPos((prev) => (prev.floating ? { ...prev, floating: false } : prev));
      return;
    }

    const r = target.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) {
      setTargetRect(null);
      setPopoverPos((prev) => (prev.floating ? { ...prev, floating: false } : prev));
      return;
    }

    let minTop = r.top;
    let minLeft = r.left;
    let maxRight = r.right;
    let maxBottom = r.bottom;

    // 入力欄のサジェスト候補が開いているときは、候補ポップアップも含めてネオン枠で囲む
    const tagInputWrap = target.closest('.tag-input');
    const suggestPopup = tagInputWrap?.querySelector<HTMLElement>('.suggest-popup:not([hidden])');
    if (suggestPopup) {
      const pr = suggestPopup.getBoundingClientRect();
      if (pr.width > 0 && pr.height > 0) {
        minTop = Math.min(minTop, pr.top);
        minLeft = Math.min(minLeft, pr.left);
        maxRight = Math.max(maxRight, pr.right);
        maxBottom = Math.max(maxBottom, pr.bottom);
      }
    }

    const top = Math.max(0, minTop - PAD);
    const left = Math.max(0, minLeft - PAD);
    const rect: TargetRect = {
      top,
      left,
      width: Math.min(window.innerWidth - left, maxRight - minLeft + PAD * 2),
      height: Math.min(window.innerHeight - top, maxBottom - minTop + PAD * 2),
    };
    setTargetRect(rect);

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const popWidth = Math.min(POPOVER_MAX_WIDTH, vw - EDGE * 2);
    const popHeight = popoverRef.current?.offsetHeight || 220;
    const centerX = rect.left + rect.width / 2;
    const clampedLeft = Math.max(EDGE, Math.min(vw - popWidth - EDGE, centerX - popWidth / 2));
    const arrowLeft = Math.max(22, Math.min(popWidth - 22, centerX - clampedLeft));

    const spaceBelow = vh - (rect.top + rect.height) - 64;
    const spaceAbove = rect.top - 64;
    const preferTop = spaceBelow < popHeight + ARROW_GAP && spaceAbove > spaceBelow;
    const placement: 'bottom' | 'top' = preferTop ? 'top' : 'bottom';
    const rawTop =
      placement === 'bottom'
        ? rect.top + rect.height + ARROW_GAP
        : rect.top - popHeight - ARROW_GAP;
    const clampedTop = Math.max(60, Math.min(vh - popHeight - 68, rawTop));

    setPopoverPos({
      floating: true,
      top: clampedTop,
      left: clampedLeft,
      arrowLeft,
      placement,
    });
  }, [step.selectors]);

  // ステップ変更時に対象カテゴリが閉じていれば自動で展開し、対象要素を視界へスクロールして計測
  useEffect(() => {
    if (step.ensureCategory) {
      const baseTab = Array.from(document.querySelectorAll<HTMLButtonElement>('.editor-tabs [role="tab"]')).find(
        (el) => el.textContent?.trim() === 'ベース' && el.getAttribute('aria-selected') === 'false',
      );
      if (baseTab) baseTab.click();
      const disclosure = document.querySelector<HTMLButtonElement>(
        `section.category[data-category="${step.ensureCategory}"] button.disclosure[aria-expanded="false"]`,
      );
      if (disclosure) disclosure.click();
    }

    const scrollAndMeasure = () => {
      const target = findTargetElement(step.selectors);
      if (target && typeof target.scrollIntoView === 'function') {
        try {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch {
          // jsdom fallback
        }
      }
      measure();
    };

    const t1 = window.setTimeout(scrollAndMeasure, 60);
    const t2 = window.setTimeout(measure, 240);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [step.id, step.ensureCategory, step.selectors, measure]);

  useLayoutEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    const observer = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => measure())
      : null;
    observer?.observe(document.body, { childList: true, subtree: true, attributes: true });
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      observer?.disconnect();
    };
  }, [measure, feedback, stepCompleted]);

  // edit-tag ステップ中に実際の編集ボタン（✎）が押されたら検知する
  useEffect(() => {
    if (step.id !== 'edit-tag' || !onEditButtonClick) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest('button[aria-label$=" を編集"]')) {
        onEditButtonClick();
      }
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [step.id, onEditButtonClick]);

  // Tab/Shift+Tab は capture フェーズで練習対象とガイド内に閉じ込める。
  // Escape は内側メニュー等が先に消費できるよう bubble フェーズで扱う。
  useEffect(() => {
    const onTabKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || isImeComposing(e)) return;
      // 確認ダイアログ等のネイティブモーダル表示中は、ダイアログ自身の Tab 操作を妨げない
      if (document.querySelector('dialog[open]')) return;
      const allowed = getAllowedFocusables(overlayRootRef.current, step);
      if (allowed.length === 0) {
        e.preventDefault();
        return;
      }
      const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const currentIndex = activeEl ? allowed.indexOf(activeEl) : -1;
      e.preventDefault();
      if (e.shiftKey) {
        const nextIndex = currentIndex <= 0 ? allowed.length - 1 : currentIndex - 1;
        allowed[nextIndex]?.focus();
      } else {
        const nextIndex = currentIndex === -1 || currentIndex >= allowed.length - 1 ? 0 : currentIndex + 1;
        allowed[nextIndex]?.focus();
      }
    };
    const onEscapeKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || isImeComposing(e)) return;
      if (document.querySelector('dialog[open]')) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onTabKeyDown, true);
    window.addEventListener('keydown', onEscapeKeyDown);
    return () => {
      window.removeEventListener('keydown', onTabKeyDown, true);
      window.removeEventListener('keydown', onEscapeKeyDown);
    };
  }, [onClose, step]);

  // オーバーレイ開始時やステップ切替時にフォーカスが背面（inert 等）に残っていたらガイド内へ移す
  useEffect(() => {
    const allowed = getAllowedFocusables(overlayRootRef.current, step);
    const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (activeEl && allowed.includes(activeEl)) return;
    const primaryBtn = popoverRef.current?.querySelector<HTMLButtonElement>('.tutorial-neon-actions .btn-primary');
    if (primaryBtn) {
      primaryBtn.focus();
      return;
    }
    allowed[0]?.focus();
  }, [step.id, step]);

  const progressPct = Math.round(((stepIndex + 1) / totalSteps) * 100);
  const isLast = stepIndex >= totalSteps - 1;

  return (
    <div ref={overlayRootRef} className="tutorial-overlay-root" role="dialog" aria-modal="false" aria-label="インタラクティブチュートリアル">
      {/* ターゲット要素の上だけくり抜く 4 分割バックドロップ（対象 UI をそのまま操作可能） */}
      {targetRect ? (
        <>
          <div className="tutorial-neon-mask" style={{ top: 0, left: 0, right: 0, height: `${targetRect.top}px` }} />
          <div
            className="tutorial-neon-mask"
            style={{
              top: `${targetRect.top}px`,
              left: 0,
              width: `${targetRect.left}px`,
              height: `${targetRect.height}px`,
            }}
          />
          <div
            className="tutorial-neon-mask"
            style={{
              top: `${targetRect.top}px`,
              left: `${targetRect.left + targetRect.width}px`,
              right: 0,
              height: `${targetRect.height}px`,
            }}
          />
          <div
            className="tutorial-neon-mask"
            style={{ top: `${targetRect.top + targetRect.height}px`, left: 0, right: 0, bottom: 0 }}
          />
          <div
            className="tutorial-neon-spotlight"
            style={{
              top: `${targetRect.top}px`,
              left: `${targetRect.left}px`,
              width: `${targetRect.width}px`,
              height: `${targetRect.height}px`,
            }}
            aria-hidden="true"
          />
        </>
      ) : (
        <div className="tutorial-neon-mask tutorial-neon-mask-full" />
      )}

      {/* 上部 Neon 進行バー */}
      <div className="tutorial-neon-bar" role="region" aria-label="チュートリアル進行バー">
        <span className="tutorial-neon-badge">NEON GUIDE・練習モード（データ保存なし）</span>
        <div className="tutorial-neon-progress-wrap" aria-hidden="true">
          <div className="tutorial-neon-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
        <span className="tutorial-neon-step-num">
          {stepIndex + 1} / {totalSteps}
        </span>
        <button
          type="button"
          className="btn btn-small tutorial-neon-btn"
          aria-expanded={showStepList}
          onClick={onToggleStepList}
        >
          目次
        </button>
        <button
          type="button"
          className="btn btn-small tutorial-neon-btn"
          onClick={onClose}
        >
          終了
        </button>
      </div>

      {/* 目次ドロップダウン */}
      {showStepList && (
        <nav className="tutorial-neon-menu" aria-label="チュートリアル目次">
          <ol className="tutorial-neon-menu-list">
            {TUTORIAL_OVERLAY_STEPS.map((item, idx) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={`tutorial-neon-menu-item${idx === stepIndex ? ' is-current' : ''}`}
                  onClick={() => onSelectStep(idx)}
                >
                  <span className="tutorial-neon-menu-chapter">{item.chapterTitle}</span>
                  <span className="tutorial-neon-menu-title">{item.title}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
      )}

      {/* 矢印付き Neon 吹き出しコーチ */}
      <aside
        ref={popoverRef}
        className={`tutorial-neon-popover${popoverPos.floating ? ' is-floating' : ' is-docked'} is-${popoverPos.placement}`}
        style={
          popoverPos.floating
            ? { top: `${popoverPos.top}px`, left: `${popoverPos.left}px` }
            : undefined
        }
        aria-live="polite"
        aria-label="操作ガイド"
      >
        {popoverPos.floating && (
          <span
            className="tutorial-neon-arrow"
            style={{ left: `${popoverPos.arrowLeft}px` }}
            aria-hidden="true"
          />
        )}
        <div className="tutorial-neon-pop-head">
          <span className="tutorial-neon-chip">{step.chapterTitle}</span>
          <span className="tutorial-neon-counter">
            ステップ {stepIndex + 1} / {totalSteps}
          </span>
        </div>

        <h2 className="tutorial-neon-title">{step.title}</h2>
        <p className="tutorial-neon-subtitle">{step.subtitle}</p>

        <div className="tutorial-neon-guide">
          <div className="tutorial-neon-row">
            <span className="tutorial-neon-tag">やってみよう</span>
            <p>{step.tryText}</p>
          </div>
          <div className="tutorial-neon-row">
            <span className="tutorial-neon-tag is-expect">起きること</span>
            <p>{step.expectText}</p>
          </div>
        </div>

        {feedback && (
          <div className="tutorial-neon-feedback" role="status">
            <div className="tutorial-neon-fb-head">
              <span className="tutorial-neon-fb-pill">あなたの操作</span>
              <strong>{feedback.action}</strong>
            </div>
            <div className="tutorial-neon-diff">
              <div className="tutorial-neon-diff-item">
                <span className="tutorial-neon-diff-label">Before</span>
                <code>{feedback.before}</code>
              </div>
              <div className="tutorial-neon-diff-item is-after">
                <span className="tutorial-neon-diff-label">After</span>
                <code>{feedback.after}</code>
              </div>
            </div>
            <p className="tutorial-neon-point">{feedback.point}</p>
          </div>
        )}

        <div className="tutorial-neon-actions">
          <button
            type="button"
            className="btn btn-small"
            disabled={stepIndex === 0}
            onClick={onPrev}
          >
            前へ
          </button>
          <div className="tutorial-neon-actions-right">
            {stepCompleted && !isLast && (
              <span className="tutorial-neon-done-badge">達成！</span>
            )}
            {isLast ? (
              <button type="button" className="btn btn-primary btn-small" onClick={onClose}>
                チュートリアルを終了
              </button>
            ) : (
              <button type="button" className="btn btn-primary btn-small" onClick={onNext}>
                {stepCompleted ? '確認して次へ' : '次へ'}
              </button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
