import { useId, useState } from 'react';
import type { CategoryKey, PromptCategoryKey, TargetId, WorkTag, WorkspaceCategoryKey } from '../types';
import { isImeComposing } from '../lib/browser';
import { CATEGORY_KEYS, categoryLabel } from '../lib/categories';
import { splitInteraction } from '../lib/interaction';
import type { RegisterTagDraft } from './RegisterTagDialog';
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
  isKnown = true,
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
  const [dictCategory, setDictCategory] = useState<CategoryKey>(() => defaultDictCategory(currentCategory));
  const [saveToDict, setSaveToDict] = useState(!isKnown);
  const [saving, setSaving] = useState(false);

  const visibleMoveTargets = moveTargets
    ? (moveTargets[0]?.id !== 'base' && splitInteraction(tag.tag).interaction !== null
        ? moveTargets.filter((group) => group.id !== 'base')
        : moveTargets)
    : undefined;
  const selectedMove = pendingMove && visibleMoveTargets
    ? visibleMoveTargets
        .flatMap((group) => group.options)
        .find((opt) => moveOptionKey(opt.target, opt.category) === pendingMove)
    : undefined;
  const hasUnsavedRename = draft.trim() !== tag.tag.trim();

  const commit = async () => {
    if (saving) return;
    const result = onEdit(tag.id, draft);
    onErrorChange(result);
    if (result) return;

    if (saveToDict && onSaveDictionary) {
      setSaving(true);
      const dictErr = await onSaveDictionary({
        tag: draft.trim(),
        alias: aliasDraft.trim(),
        category: dictCategory,
        default_weight: tag.weight,
      });
      setSaving(false);
      if (dictErr) {
        onErrorChange(dictErr);
        return;
      }
    }
    onCancel();
  };

  const commitMove = () => {
    if (!selectedMove || hasUnsavedRename || !onMoveTag) return;
    onMoveTag(tag.id, selectedMove.target, selectedMove.category);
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

      {/* 単体編集からそのまま辞書登録・読み・登録カテゴリを指定できる（アコーディオンなし） */}
      {onSaveDictionary && (
        <div className="tag-edit-section">
          <div className="tag-edit-grid">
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
            <label className="tag-edit-field">
              <span>登録カテゴリ</span>
              <select
                aria-label={`${tag.tag} の辞書登録カテゴリ`}
                value={dictCategory}
                onChange={(e) => {
                  setDictCategory(e.target.value as CategoryKey);
                  setSaveToDict(true);
                }}
              >
                {CATEGORY_KEYS.map((key) => (
                  <option key={key} value={key}>{categoryLabel(key)}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="tag-edit-dict-check">
            <input
              type="checkbox"
              checked={saveToDict}
              onChange={(e) => setSaveToDict(e.target.checked)}
            />
            <span>辞書にも登録・更新する</span>
          </label>
        </div>
      )}

      {/* カテゴリ移動もアコーディオンを廃止してフラットに表示 */}
      {visibleMoveTargets && visibleMoveTargets.length > 0 && onMoveTag && (
        <div className="tag-edit-move-row">
          <select
            className="tag-edit-move"
            aria-label={`${tag.tag} の移動先カテゴリ`}
            value={selectedMove ? pendingMove : ''}
            onChange={(e) => onPendingMoveChange(e.target.value)}
          >
            <option value="" disabled>カテゴリ移動</option>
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
          <button
            type="button"
            className="btn btn-small"
            aria-label={`${tag.tag} を移動`}
            title={hasUnsavedRename ? 'タグ名の変更を先に保存してください' : undefined}
            disabled={!selectedMove || hasUnsavedRename}
            onClick={commitMove}
          >
            移動
          </button>
          {hasUnsavedRename && (
            <p className="hint tag-edit-move-note" role="note">タグ名を変更したままでは移動できません。先に✓で保存してください。</p>
          )}
        </div>
      )}

      <p className="tag-edit-hint">Enter で保存・Esc でキャンセル</p>
      {!onSaveDictionary && aliasText && <span className="tag-alias tag-alias-edit">日本語名: {aliasText}</span>}
      {error && <span id={errorId} className="tag-edit-error" role="alert">{error}</span>}
    </div>
  );
}
