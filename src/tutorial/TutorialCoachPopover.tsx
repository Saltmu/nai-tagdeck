import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { CoachFeedback, TutorialMode, TutorialStep } from './tutorialData';

interface Props {
  step: TutorialStep;
  stepIndex: number;
  totalSteps: number;
  chapterLabel: string;
  mode: TutorialMode;
  targetId: string;
  anchorRef: RefObject<HTMLElement | null>;
  feedback: CoachFeedback | null;
  stepCompleted: boolean;
  onNextStep: () => void;
}

interface PopoverPos {
  floating: boolean;
  top: number;
  left: number;
  arrowLeft: number;
  placement: 'bottom' | 'top';
}

const POPOVER_MAX_WIDTH = 360;
const EDGE_MARGIN = 12;
const ARROW_GAP = 12;

export function TutorialCoachPopover({
  step,
  stepIndex,
  totalSteps,
  chapterLabel,
  mode,
  targetId,
  anchorRef,
  feedback,
  stepCompleted,
  onNextStep,
}: Props) {
  const popoverRef = useRef<HTMLElement>(null);
  const [pos, setPos] = useState<PopoverPos>({
    floating: false,
    top: 0,
    left: 0,
    arrowLeft: 28,
    placement: 'bottom',
  });

  useLayoutEffect(() => {
    const compute = () => {
      const container = anchorRef.current;
      const pop = popoverRef.current;
      if (!container || !pop) return;
      const target = container.querySelector<HTMLElement>(`[data-coach-target="${targetId}"]`);
      if (!target) {
        setPos((prev) => (prev.floating ? { ...prev, floating: false } : prev));
        return;
      }

      const containerRect = container.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      // 狭い画面やレイアウト寸法が 0（jsdom 等）の場合はインライン吹き出しとして確実に表示
      if (
        containerRect.width < 768 ||
        targetRect.width <= 0 ||
        targetRect.height <= 0
      ) {
        setPos((prev) => (prev.floating ? { ...prev, floating: false } : prev));
        return;
      }

      const popWidth = Math.min(POPOVER_MAX_WIDTH, containerRect.width - EDGE_MARGIN * 2);
      const popHeight = pop.offsetHeight || 190;
      const targetCenterX = targetRect.left - containerRect.left + targetRect.width / 2;
      const rawLeft = targetCenterX - popWidth / 2;
      const clampedLeft = Math.max(
        EDGE_MARGIN,
        Math.min(containerRect.width - popWidth - EDGE_MARGIN, rawLeft),
      );
      const arrowLeft = Math.max(20, Math.min(popWidth - 20, targetCenterX - clampedLeft));

      const spaceBelow = containerRect.bottom - targetRect.bottom;
      const spaceAbove = targetRect.top - containerRect.top;
      const preferTop = spaceBelow < popHeight + ARROW_GAP + 16 && spaceAbove > spaceBelow;
      const placement: 'bottom' | 'top' = preferTop ? 'top' : 'bottom';
      const top =
        placement === 'bottom'
          ? targetRect.bottom - containerRect.top + ARROW_GAP
          : Math.max(EDGE_MARGIN, targetRect.top - containerRect.top - popHeight - ARROW_GAP);

      setPos({ floating: true, top, left: clampedLeft, arrowLeft, placement });
    };

    compute();
    window.addEventListener('resize', compute);
    window.addEventListener('scroll', compute, true);
    return () => {
      window.removeEventListener('resize', compute);
      window.removeEventListener('scroll', compute, true);
    };
  }, [anchorRef, targetId, step.id, feedback, stepCompleted]);

  return (
    <aside
      ref={popoverRef}
      className={`tutorial-coach-popover${pos.floating ? ' is-floating' : ' is-inline'} is-${pos.placement}`}
      style={
        pos.floating
          ? {
              top: `${pos.top}px`,
              left: `${pos.left}px`,
            }
          : undefined
      }
      role="region"
      aria-label="操作ガイド吹き出し"
      aria-live="polite"
    >
      {pos.floating && (
        <span
          className="tutorial-coach-arrow"
          style={{ left: `${pos.arrowLeft}px` }}
          aria-hidden="true"
        />
      )}
      <div className="tutorial-coach-head">
        <span className="tutorial-coach-chapter">{chapterLabel}</span>
        <span className="tutorial-coach-counter">
          ステップ {stepIndex + 1} / {totalSteps}
        </span>
      </div>

      <h2 className="tutorial-coach-title">{step.title}</h2>
      <p className="tutorial-coach-subtitle">{step.subtitle}</p>

      {mode === 'try' && (
        <div className="tutorial-coach-guide">
          <div className="tutorial-coach-row">
            <span className="tutorial-coach-label">やってみよう</span>
            <p>{step.tryText}</p>
          </div>
          <div className="tutorial-coach-row">
            <span className="tutorial-coach-label is-expect">起きること</span>
            <p>{step.expectText}</p>
          </div>
        </div>
      )}

      {feedback && (
        <div className="tutorial-coach-feedback" role="status">
          <div className="tutorial-coach-fb-action">
            <span className="tutorial-coach-fb-badge">あなたの操作</span>
            <strong>{feedback.action}</strong>
          </div>
          <div className="tutorial-coach-diff">
            <div className="tutorial-coach-diff-item is-before">
              <span className="tutorial-coach-diff-tag">Before</span>
              <code>{feedback.before}</code>
            </div>
            <div className="tutorial-coach-diff-item is-after">
              <span className="tutorial-coach-diff-tag">After</span>
              <code>{feedback.after}</code>
            </div>
          </div>
          <p className="tutorial-coach-point">
            <strong>ポイント：</strong>
            {feedback.point}
          </p>
        </div>
      )}

      {stepCompleted && step.id !== 'complete' && (
        <div className="tutorial-coach-complete">
          <span className="tutorial-coach-done-text">ステップ達成！</span>
          <button type="button" className="btn btn-primary btn-small" onClick={onNextStep}>
            確認して次へ
          </button>
        </div>
      )}
    </aside>
  );
}
