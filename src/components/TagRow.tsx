import { memo, useCallback, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { CategoryKey, PromptCategoryKey, TargetId, WorkTag, WorkspaceCategoryKey } from '../types';
import { categoryLabel } from '../lib/categories';
import { WEIGHT_MAX, WEIGHT_MIN, WEIGHT_STEP, clampWeight, isNeutralWeight } from '../lib/prompt';
import { highlightTag } from '../lib/tagSearch';
import { useWindowPointerDrag } from '../hooks/useWindowPointerDrag';
import type { RegisterTagDraft } from '../hooks/useTagRegistration';
import { TagRowEditor } from './TagRowEditor';
import { WeightInput } from './WeightInput';
import { EditIcon, TrashIcon } from './icons';

const LONG_PRESS_DELAY_MS = 320;
const INTERACTIVE_CONTROL_SELECTOR = 'button, select, textarea, a, input:not([type="checkbox"]), .weight-control';

export interface DragStartPayload {
  clientY: number;
  rect: DOMRect;
}

export interface MoveTargetOption {
  target: TargetId;
  category: PromptCategoryKey;
  label: string;
  /** 集約カテゴリの選択肢である場合に、所属する内部カテゴリ一覧。 */
  categories?: readonly CategoryKey[];
}

export interface MoveTargetGroup {
  id: TargetId;
  label: string;
  options: readonly MoveTargetOption[];
}

interface Props {
  tag: WorkTag;
  /** FLIP アニメーションで要素を識別する安定キー（未指定時は tag.id）。 */
  rowKey?: string;
  onToggle: (id: string) => void;
  onWeight: (id: string, weight: number) => void;
  onEdit: (id: string, tag: string) => string | null;
  onRemove: (id: string) => void;
  /** 辞書に登録されている日本語名・よみ。 */
  aliases?: string | readonly string[];
  /** 現在のカテゴリ（単体編集からの辞書登録の初期値に使う）。 */
  currentCategory?: WorkspaceCategoryKey;
  /** 集約表示時の現在カテゴリ表示名。 */
  currentCategoryLabel?: string;
  /** 辞書に登録済みのタグか（単体編集の補助情報）。 */
  isKnown?: boolean;
  /** 単体編集からの辞書登録・更新ハンドラ。 */
  onSaveDictionary?: (draft: RegisterTagDraft) => Promise<string | null>;
  /** 未分類カテゴリからの移動先一覧。 */
  moveDestinations?: readonly PromptCategoryKey[];
  /** 未分類移動先ボタン・セレクトの表示名解決関数（省略時は categoryLabel）。 */
  formatMoveCategoryLabel?: (category: PromptCategoryKey) => string;
  /** 単語ベクトルで推定した移動先候補カテゴリ（ベースの未分類行に表示）。 */
  suggestedCategory?: PromptCategoryKey;
  onMoveCategory?: (id: string, to: PromptCategoryKey) => void;
  /** 編集モードで表示するカテゴリ・ターゲット移動先一覧。 */
  moveTargets?: readonly MoveTargetGroup[];
  onMoveTag?: (id: string, toTarget: TargetId, toCategory: PromptCategoryKey) => void;
  /** 検索語。一致した範囲を目立たせる。 */
  query?: string;
  /** 並べ替えモード。 */
  sorting?: boolean;
  /** 通常表示からの長押し並べ替えを許可するか。 */
  canLongPressDrag?: boolean;
  /** この行が現在ドラッグ元のプレースホルダーか。 */
  isDragSource?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onMove?: (id: string, delta: -1 | 1) => void;
  /** ドラッグ開始時（並べ替えモード／長押し成立時）に行の矩形とポインター縦位置を渡す。 */
  onDragStart?: (id: string, payload: DragStartPayload) => void;
  /** ドラッグ中、ポインターの縦位置を渡す。 */
  onDrag?: (id: string, clientY: number) => void;
  /** ドラッグ終了時に呼ぶ。 */
  onDragEnd?: (id: string) => void;
}

function HighlightText({ text, query }: { text: string; query: string }) {
  const parts = highlightTag(text, query);
  return (
    <>
      {parts.map((part, index) => (part.match ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>))}
    </>
  );
}

function TagLabel({ tag, query, title }: { tag: string; query: string; title?: string }) {
  return (
    <span className="tag-name" title={title || undefined}>
      <HighlightText text={tag} query={query} />
    </span>
  );
}

function AliasLabel({ alias, query }: { alias: string; query: string }) {
  return (
    <span className="tag-alias">
      <HighlightText text={alias} query={query} />
    </span>
  );
}

export const TagRow = memo(function TagRow({
  tag,
  rowKey,
  onToggle,
  onWeight,
  onEdit,
  onRemove,
  aliases,
  currentCategory,
  currentCategoryLabel,
  isKnown = true,
  onSaveDictionary,
  moveDestinations,
  formatMoveCategoryLabel = categoryLabel,
  suggestedCategory,
  onMoveCategory,
  moveTargets,
  onMoveTag,
  query = '',
  sorting = false,
  canLongPressDrag = false,
  isDragSource = false,
  canMoveUp = false,
  canMoveDown = false,
  onMove,
  onDragStart,
  onDrag,
  onDragEnd,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(tag.tag);
  const [pendingMove, setPendingMove] = useState('');
  const [error, setError] = useState<string | null>(null);
  const rowRef = useRef<HTMLLIElement>(null);

  const isEditing = editing && !sorting;
  const longPressEnabled = !sorting && !isEditing && canLongPressDrag && Boolean(onDrag);
  const dragEnabled = sorting || longPressEnabled;

  const { pressing, dragging, startDrag, consumeSuppressedClick } = useWindowPointerDrag({
    enabled: dragEnabled,
    longPressDelay: sorting ? 0 : LONG_PRESS_DELAY_MS,
    resetKey: sorting ? 'sort' : 'long-press',
    onStart: ({ clientY }) => {
      const rect = rowRef.current?.getBoundingClientRect();
      if (rect) onDragStart?.(tag.id, { clientY, rect });
    },
    onMove: (clientY) => onDrag?.(tag.id, clientY),
    onEnd: () => onDragEnd?.(tag.id),
  });

  const handleRowPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLLIElement>) => {
      if (!longPressEnabled) return;
      const targetEl = e.target instanceof Element ? e.target : null;
      if (targetEl?.closest(INTERACTIVE_CONTROL_SELECTOR)) return;
      startDrag(e);
    },
    [longPressEnabled, startDrag],
  );

  const handleRowClickCapture = useCallback(
    (e: ReactMouseEvent<HTMLLIElement>) => {
      if (consumeSuppressedClick()) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    [consumeSuppressedClick],
  );

  const handleRowContextMenu = useCallback(
    (e: ReactMouseEvent<HTMLLIElement>) => {
      if (pressing || dragging) {
        e.preventDefault();
      }
    },
    [pressing, dragging],
  );

  const handleWeightChange = useCallback((weight: number) => onWeight(tag.id, weight), [onWeight, tag.id]);
  const step = (delta: number) => onWeight(tag.id, clampWeight(tag.weight + delta));
  const weightTone = tag.weight <= 0 ? ' is-negative' : isNeutralWeight(tag.weight) ? '' : ' is-weighted';
  const aliasList = typeof aliases === 'string' ? (aliases ? [aliases] : []) : (aliases ?? []);
  const aliasText = aliasList.join(' / ');
  const dragSource = isDragSource || dragging;

  const rowClassName = [
    'tag-row',
    tag.enabled ? '' : 'is-off',
    isEditing ? 'is-editing' : '',
    longPressEnabled ? 'is-long-pressable' : '',
    pressing ? 'is-pressing' : '',
    dragSource ? 'is-drag-source' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <li
      ref={rowRef}
      className={rowClassName}
      data-tag-row-key={rowKey ?? tag.id}
      onPointerDown={longPressEnabled ? handleRowPointerDown : undefined}
      onClickCapture={longPressEnabled ? handleRowClickCapture : undefined}
      onContextMenu={longPressEnabled ? handleRowContextMenu : undefined}
    >
      {isEditing ? (
        <TagRowEditor
          tag={tag}
          aliasText={aliasText}
          draft={draft}
          pendingMove={pendingMove}
          error={error}
          currentCategory={currentCategory}
          currentCategoryLabel={currentCategoryLabel}
          isKnown={isKnown}
          moveTargets={moveTargets}
          onDraftChange={setDraft}
          onPendingMoveChange={setPendingMove}
          onErrorChange={setError}
          onEdit={onEdit}
          onMoveTag={onMoveTag}
          onSaveDictionary={onSaveDictionary}
          onCancel={() => setEditing(false)}
        />
      ) : sorting ? (
        <>
          <span
            className={`tag-check drag-area${dragging ? ' is-dragging' : ''}`}
            onPointerDown={startDrag}
          >
            <span className="drag-handle" aria-hidden="true">||</span>
            <span className="tag-text-stack">
              <TagLabel tag={tag.tag} query={query} title={aliasText} />
              {aliasText && <AliasLabel alias={aliasText} query={query} />}
            </span>
          </span>
          <div className="sort-control">
            <button
              type="button"
              className="icon-btn"
              aria-label={`${tag.tag} を上へ`}
              disabled={!canMoveUp}
              onClick={canMoveUp && onMove ? () => onMove(tag.id, -1) : undefined}
            >
              ↑
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={`${tag.tag} を下へ`}
              disabled={!canMoveDown}
              onClick={canMoveDown && onMove ? () => onMove(tag.id, 1) : undefined}
            >
              ↓
            </button>
          </div>
        </>
      ) : (
        <>
          <label className="tag-check">
            <input type="checkbox" checked={tag.enabled} onChange={() => onToggle(tag.id)} />
            <span className="tag-text-stack">
              <TagLabel tag={tag.tag} query={query} title={aliasText} />
              {aliasText && <AliasLabel alias={aliasText} query={query} />}
            </span>
          </label>
          <button
            type="button"
            className="icon-btn"
            aria-label={`${tag.tag} を編集`}
            title="このタグを編集・辞書登録"
            onClick={() => { setDraft(tag.tag); setPendingMove(''); setError(null); setEditing(true); }}
          >
            <EditIcon />
          </button>
          <div className={`weight-control${weightTone}`}>
            <button
              type="button"
              className="step-btn"
              aria-label={`${tag.tag} を弱める`}
              disabled={tag.weight <= WEIGHT_MIN}
              onClick={() => step(-WEIGHT_STEP)}
            >
              −
            </button>
            <WeightInput value={tag.weight} label={`${tag.tag} の重み`} onChange={handleWeightChange} />
            <button
              type="button"
              className="step-btn"
              aria-label={`${tag.tag} を強める`}
              disabled={tag.weight >= WEIGHT_MAX}
              onClick={() => step(WEIGHT_STEP)}
            >
              ＋
            </button>
          </div>
          <button
            type="button"
            className="icon-btn icon-btn-danger"
            aria-label={`${tag.tag} を削除`}
            title="このタグを削除"
            onClick={() => onRemove(tag.id)}
          >
            <TrashIcon />
          </button>
          {/* 未分類行の移動系は通常カテゴリと同じ並び（編集・重み・削除）の後ろに置く */}
          {suggestedCategory && onMoveCategory && (
            <button
              type="button"
              className="btn btn-small tag-category-suggest"
              aria-label={`${tag.tag} を候補カテゴリ「${formatMoveCategoryLabel(suggestedCategory)}」へ移動`}
              title={`候補カテゴリ「${formatMoveCategoryLabel(suggestedCategory)}」へ移動`}
              onClick={() => onMoveCategory(tag.id, suggestedCategory)}
            >
              候補: {formatMoveCategoryLabel(suggestedCategory)}
            </button>
          )}
          {moveDestinations && onMoveCategory && (
            <select
              className="tag-category-move"
              aria-label={`${tag.tag} の移動先カテゴリ`}
              value=""
              onChange={(e) => {
                const to = moveDestinations.find((key) => key === e.target.value);
                if (to) onMoveCategory(tag.id, to);
              }}
            >
              <option value="" disabled>移動先</option>
              {moveDestinations.map((key) => (
                <option key={key} value={key}>{formatMoveCategoryLabel(key)}</option>
              ))}
            </select>
          )}
        </>
      )}
    </li>
  );
});
