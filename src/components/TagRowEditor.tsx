import { useId, useState } from 'react';
import type { CategoryKey, PromptCategoryKey, TargetId, WorkTag, WorkspaceCategoryKey } from '../types';
import { isImeComposing } from '../lib/browser';
import { CATEGORY_KEYS, categoryLabel } from '../lib/categories';
import { splitInteraction } from '../lib/interaction';
import { normalize } from '../lib/tagText';
import type { RegisterTagDraft } from '../hooks/useTagRegistration';
import type { MoveTargetGroup } from './TagRow';
import { CheckIcon, CloseIcon } from './icons';

function moveOptionKey(target: TargetId, category: PromptCategoryKey): string {
  return JSON.stringify([target, category]);
}

function defaultDictCategory(category?: WorkspaceCategoryKey): CategoryKey {
  if (!category || category === 'unclassified') return 'subject';
  return category;
}

interface Props {
  tag: WorkTag;
  aliasText: string;
  draft: string;
  pendingMove: string;
  error: string | null;
  currentCategory?: WorkspaceCategoryKey;
  /** 集約表示時の現在カテゴリ見出し（省略時は currentCategory の表示名）。 */
  currentCategoryLabel?: string;
  isKnown?: boolean;
  moveTargets?: readonly MoveTargetGroup[];
  onDraftChange: (value: string) => void;
  onPendingMoveChange: (value: string) => void;
  onErrorChange: (error: string | null) => void;
  onEdit: (id: string, tag: string) => string | null;
  onMoveTag?: (id: string, toTarget: TargetId, toCategory: PromptCategoryKey) => void;
  onSaveDictionary?: (draft: RegisterTagDraft) => Promise<string | null>;
  onCancel: () => void;
}

export function TagRowEditor({
  tag,
  aliasText,
  draft,
  pendingMove,
  error,
  currentCategory,
  currentCategoryLabel,
  isKnown,
  moveTargets,
  onDraftChange,
  onPendingMoveChange,
  onErrorChange,
  onEdit,
  onMoveTag,
  onSaveDictionary,
  onCancel,
}: Props) {
  const errorId = useId();
  const [aliasDraft, setAliasDraft] = useState(aliasText);
  const [fallbackDictCategory, setFallbackDictCategory] = useState<CategoryKey>(() => defaultDictCategory(currentCategory));
  // 辞書反映チェックボックスは未登録タグも含めて既定 OFF にする。
  const [saveToDict, setSaveToDict] = useState(false);
  const [saving, setSaving] = useState(false);

  const visibleMoveTargets = moveTargets
    ? (moveTargets[0]?.id !== 'base' && splitInteraction(tag.tag).interaction !== null
        ? moveTargets.filter((group) => group.id !== 'base')
        : moveTargets)
    : undefined;
  const hasMoveTargets = Boolean(visibleMoveTargets && visibleMoveTargets.length > 0 && onMoveTag);
  const selectedMove = pendingMove && visibleMoveTargets
    ? visibleMoveTargets
        .flatMap((group) => group.options)
        .find((opt) => moveOptionKey(opt.target, opt.category) === pendingMove)
    : undefined;

  const targetCategoryForDict: CategoryKey = hasMoveTargets
    ? (selectedMove
        ? selectedMove.category === 'unclassified'
          ? 'subject'
          : selectedMove.category
        : defaultDictCategory(currentCategory))
    : fallbackDictCategory;

  const hasExplicitDictCategory = hasMoveTargets
    ? Boolean(selectedMove && selectedMove.category !== 'unclassified')
    : currentCategory !== 'negative' && fallbackDictCategory !== defaultDictCategory(currentCategory);

  const isStayingUnclassifiedForDict =
    saveToDict &&
    Boolean(onSaveDictionary) &&
    hasMoveTargets &&
    ((!selectedMove && currentCategory === 'unclassified') || selectedMove?.category === 'unclassified');
  const willPreserveExistingDictCategory =
    Boolean(isKnown) && !hasExplicitDictCategory && normalize(draft) === normalize(tag.tag);

  const commit = async () => {
    if (saving) return;
    const result = onEdit(tag.id, draft);
    onErrorChange(result);
    if (result) return;

    if (saveToDict && onSaveDictionary) {
      setSaving(true);
      const preserveCategoryWithin =
        hasExplicitDictCategory && selectedMove?.categories && selectedMove.categories.length > 1
          ? selectedMove.categories
          : undefined;
      const dictErr = await onSaveDictionary({
        tag: draft.trim(),
        alias: aliasDraft.trim(),
        category: targetCategoryForDict,
        default_weight: tag.weight,
        ...(hasExplicitDictCategory ? {} : { preserveExistingCategory: true }),
        ...(preserveCategoryWithin ? { preserveCategoryWithin } : {}),
      });
      setSaving(false);
      if (dictErr) {
        onErrorChange(dictErr);
        return;
      }
    }

    if (selectedMove && onMoveTag) {
      onMoveTag(tag.id, selectedMove.target, selectedMove.category);
    }
    onCancel();
  };

  return (
    <div className="tag-edit">
      <div className="tag-edit-top">
        <input
          type="text"
          aria-label={`${tag.tag} のタグを編集`}
          aria-invalid={!!error}
          aria-describedby={error ? errorId : undefined}
          value={draft}
          autoFocus
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(e) => { onDraftChange(e.target.value); onErrorChange(null); }}
          onKeyDown={(e) => {
            if (isImeComposing(e)) return;
            if (e.key === 'Enter') { e.preventDefault(); void commit(); }
            if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
          }}
        />
        <button
          type="button"
          className="icon-btn"
          aria-label="保存"
          title="保存"
          disabled={saving}
          onClick={() => void commit()}
        >
          <CheckIcon />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="キャンセル"
          title="キャンセル"
          disabled={saving}
          onClick={onCancel}
        >
          <CloseIcon />
        </button>
      </div>

      {/* 日本語名・読みと、カテゴリ（移動先・辞書登録カテゴリ兼用）をフラットに配置 */}
      {(onSaveDictionary || hasMoveTargets) && (
        <div className="tag-edit-section">
          <div className="tag-edit-grid">
            {onSaveDictionary && (
              <label className="tag-edit-field">
                <span>日本語名・読み</span>
                <input
                  type="text"
                  aria-label={`${tag.tag} の日本語名・読み`}
                  placeholder="例: 夕焼け ゆうやけ"
                  value={aliasDraft}
                  onChange={(e) => {
                    setAliasDraft(e.target.value);
                    setSaveToDict(true);
                    onErrorChange(null);
                  }}
                  onKeyDown={(e) => {
                    if (isImeComposing(e)) return;
                    if (e.key === 'Enter') { e.preventDefault(); void commit(); }
                    if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
                  }}
                />
              </label>
            )}
            <label className="tag-edit-field">
              <span>カテゴリ</span>
              {hasMoveTargets && visibleMoveTargets ? (
                <select
                  className="tag-edit-move"
                  aria-label={`${tag.tag} のカテゴリ`}
                  value={selectedMove ? pendingMove : ''}
                  onChange={(e) => onPendingMoveChange(e.target.value)}
                >
                  <option value="">
                    {currentCategoryLabel
                      ? `${currentCategoryLabel}（現在）`
                      : currentCategory
                        ? `${categoryLabel(currentCategory)}（現在）`
                        : '現在のまま'}
                  </option>
                  {visibleMoveTargets.length === 1
                    ? visibleMoveTargets[0]!.options.map((opt) => {
                        const key = moveOptionKey(opt.target, opt.category);
                        return <option key={key} value={key}>{opt.label}</option>;
                      })
                    : visibleMoveTargets.map((group) => (
                        <optgroup key={group.id} label={group.label}>
                          {group.options.map((opt) => {
                            const key = moveOptionKey(opt.target, opt.category);
                            return <option key={key} value={key}>{`${group.label} / ${opt.label}`}</option>;
                          })}
                        </optgroup>
                      ))}
                </select>
              ) : currentCategory === 'negative' ? (
                <select
                  className="tag-edit-move"
                  aria-label={`${tag.tag} のカテゴリ`}
                  value="negative"
                  disabled
                >
                  <option value="negative">ネガティブ</option>
                </select>
              ) : (
                <select
                  className="tag-edit-move"
                  aria-label={`${tag.tag} のカテゴリ`}
                  value={fallbackDictCategory}
                  onChange={(e) => setFallbackDictCategory(e.target.value as CategoryKey)}
                >
                  {CATEGORY_KEYS.map((key) => (
                    <option key={key} value={key}>{categoryLabel(key)}</option>
                  ))}
                </select>
              )}
            </label>
          </div>
          {onSaveDictionary && (
            <label className="tag-edit-dict-check">
              <input
                type="checkbox"
                checked={saveToDict}
                onChange={(e) => setSaveToDict(e.target.checked)}
              />
              <span>辞書にも登録・更新する</span>
            </label>
          )}
          {isStayingUnclassifiedForDict && (
            <p className="hint tag-edit-move-note">
              {willPreserveExistingDictCategory
                ? '既存の辞書登録があるため、登録済みのカテゴリを保ったまま読み・重みを更新します。'
                : '未分類のまま新規に辞書登録する場合は「被写体」に登録されます。'}
            </p>
          )}
        </div>
      )}

      <p className="tag-edit-hint">Enter で保存・Esc でキャンセル</p>
      {!onSaveDictionary && aliasText && <span className="tag-alias tag-alias-edit">日本語名: {aliasText}</span>}
      {error && <span id={errorId} className="tag-edit-error" role="alert">{error}</span>}
    </div>
  );
}
