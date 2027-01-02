import { useRef, useState, type Dispatch, type RefObject } from 'react';
import type { Character, DictEntry, GenerationProviderId, WeightSyntax, WorkspaceCategoryKey } from '../types';
import type { TagFilter } from '../lib/tagSearch';
import { displayedCharacterName, type WorkspaceAction } from '../lib/workspace';
import {
  CHARACTER_CATEGORY_GROUPS,
  CHARACTER_CATEGORY_KEYS,
  UNCLASSIFIED_CATEGORY_GROUP,
} from '../lib/categories';
import { MAX_CHARACTERS, MAX_ENABLED_CHARACTERS } from '../lib/characterLimits';
import { buildPrompt } from '../lib/prompt';
import { CategorySection } from './CategorySection';
import type { TagInputDraft } from './TagInput';
import type { RegisterTagDraft } from '../hooks/useTagRegistration';
import { CharacterCenterPicker, type PeerCharacterCenter } from './CharacterCenterPicker';
import { NumberField } from './NumberField';
import { useDialogs } from './Dialogs';

/** キャラクタープロンプトの先頭に書く種類（人数は付けない）。 */
const CHARACTER_KINDS = ['girl', 'boy', 'other'] as const;

interface Props {
  character: Character;
  index: number;
  count: number;
  dispatch: Dispatch<WorkspaceAction>;
  entries: DictEntry[];
  syntax: WeightSyntax;
  isKnown: (tag: string) => boolean;
  onCopy: (text: string, label: string) => void;
  notify: (message: string) => void;
  onSaveDictionary?: (draft: RegisterTagDraft) => Promise<string | null>;
  /** 個別指定がないキャラに付ける共通ネガティブ。 */
  sharedNegative: string;
  /** ポーズにタグを追加したとき（キャラ同士の動作なら相手にも付けるか尋ねる）。 */
  onPoseAdded?: (tag: string) => void;
  /** 表示中のタグ検索と ON 絞り込み。 */
  filter?: TagFilter;
  /** 生成対象が ON のキャラクター数。複製を OFF で足すときの案内に使う。 */
  enabledCount: number;
  /** 生成先プロバイダ（ローカル時はキャラクター座標指定を無効化する）。 */
  provider?: GenerationProviderId;
  /** 位置ピッカーの縦横比に使う出力画像サイズ。 */
  canvasSize?: { width: number; height: number };
  /** 位置ピッカー上に同時表示する他の ON キャラクター。 */
  peerCenters?: readonly PeerCharacterCenter[];
  /** タグ移動先に使うキャラクター一覧。 */
  characterTargets?: readonly { id: string; label: string }[];
  /** Editor から共有されるエイリアス索引。 */
  aliasMap?: ReadonlyMap<string, readonly string[]>;
  /** 親（Editor）側で保持するカテゴリ別の入力ドラフト参照取得関数。 */
  getDraftRef?: (category: WorkspaceCategoryKey) => RefObject<TagInputDraft>;
  /** 親（Editor）側でタブ切替をまたいで保持する未分類入力ドラフト参照。 */
  unclassifiedDraftRef?: RefObject<TagInputDraft>;
  /** 親（Editor）側で管理する未分類ドラフト有無。 */
  unclassifiedHasDraft?: boolean;
  /** 未分類入力欄の未確定ドラフト有無が変わったときの通知（すべて開く／閉じる対象に反映する）。 */
  onUnclassifiedDraftPresenceChange?: (hasDraft: boolean) => void;
}

export function CharacterCard({
  character,
  index,
  count,
  dispatch,
  entries,
  syntax,
  isKnown,
  onCopy,
  notify,
  onSaveDictionary,
  sharedNegative,
  onPoseAdded,
  filter,
  enabledCount,
  provider = 'novelai',
  canvasSize = { width: 832, height: 1216 },
  peerCenters = [],
  characterTargets,
  aliasMap,
  getDraftRef,
  unclassifiedDraftRef: externalUnclassifiedDraftRef,
  unclassifiedHasDraft: externalUnclassifiedHasDraft,
  onUnclassifiedDraftPresenceChange,
}: Props) {
  const { id, enabled, tags } = character;
  const name = displayedCharacterName(character, index);
  const prompt = buildPrompt(tags, syntax, CHARACTER_CATEGORY_KEYS);
  const tagCount = CHARACTER_CATEGORY_KEYS.reduce((n, k) => n + tags[k].length, 0);

  const dialogs = useDialogs();
  const remove = async () => {
    if (
      tagCount > 0 &&
      !(await dialogs.confirm(`「${name}」とそのタグ ${tagCount}件を削除しますか？`, { okLabel: '削除', danger: true }))
    ) {
      return;
    }
    dispatch({ type: 'removeCharacter', id });
  };

  const atSaveLimit = count >= MAX_CHARACTERS;
  const duplicate = () => {
    if (atSaveLimit) return;
    dispatch({ type: 'duplicateCharacter', id });
    if (enabled && enabledCount >= MAX_ENABLED_CHARACTERS) {
      notify(`生成対象は最大${MAX_ENABLED_CHARACTERS}人のため、「${name}（コピー）」はOFFで追加しました`);
    }
  };

  const internalUnclassifiedDraftRef = useRef<TagInputDraft>({ text: '', picked: null });
  const unclassifiedDraftRef = externalUnclassifiedDraftRef ?? internalUnclassifiedDraftRef;
  const [localUnclassifiedHasDraft, setLocalUnclassifiedHasDraft] = useState(false);
  const unclassifiedHasDraft = externalUnclassifiedHasDraft ?? localUnclassifiedHasDraft;
  const handleUnclassifiedDraftPresenceChange = (hasDraft: boolean) => {
    setLocalUnclassifiedHasDraft(hasDraft);
    onUnclassifiedDraftPresenceChange?.(hasDraft);
  };
  const characterGroups =
    tags.unclassified.length > 0 || unclassifiedHasDraft
      ? [...CHARACTER_CATEGORY_GROUPS, UNCLASSIFIED_CATEGORY_GROUP]
      : CHARACTER_CATEGORY_GROUPS;

  return (
    <section className={`character${enabled ? '' : ' is-off'}`} aria-label={name}>
      <div className="card character-panel">
        <div className="character-head">
          <input
            className="character-name"
            value={character.name}
            placeholder={`キャラ${index + 1}`}
            aria-label="キャラクターの呼び名（プロンプトには出力しません）"
            onChange={(e) => dispatch({ type: 'renameCharacter', id, name: e.target.value })}
          />
          <div className="head-actions">
            <button type="button" className="btn btn-small" disabled={!prompt} onClick={() => onCopy(prompt, name)}>
              コピー
            </button>
            <button
              type="button"
              className="btn btn-small"
              aria-label={`${name} を複製`}
              title={`${name} を複製`}
              disabled={atSaveLimit}
              onClick={duplicate}
            >
              複製
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={`${name} を左へ`}
              title={`${name} を左へ`}
              disabled={index === 0}
              onClick={() => dispatch({ type: 'moveCharacter', id, delta: -1 })}
            >
              ←
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={`${name} を右へ`}
              title={`${name} を右へ`}
              disabled={index === count - 1}
              onClick={() => dispatch({ type: 'moveCharacter', id, delta: 1 })}
            >
              →
            </button>
            <button type="button" className="icon-btn icon-btn-danger" aria-label={`${name} を削除`} onClick={remove}>
              ✕
            </button>
          </div>
        </div>

        <div className="character-extra">
          <label className="check-line">
            <input
              type="checkbox"
              checked={character.negative !== undefined}
              onChange={(e) => dispatch({
                type: 'setCharacterNegative',
                id,
                negative: e.target.checked ? sharedNegative : null,
              })}
            />
            個別のネガティブを使う
          </label>
          {character.negative !== undefined && (
            <textarea
              rows={2}
              spellCheck={false}
              autoCapitalize="off"
              aria-label={`${name} の個別ネガティブ`}
              value={character.negative}
              onChange={(e) => dispatch({ type: 'setCharacterNegative', id, negative: e.target.value })}
            />
          )}
          {character.negative !== undefined && (
            <p className="hint">空欄にすると、このキャラにはネガティブを付けません。チェックを外すと共通の文面に戻します。</p>
          )}
          <label className="check-line">
            <input
              type="checkbox"
              checked={character.center !== undefined}
              disabled={provider === 'sd-server'}
              onChange={(e) => dispatch({
                type: 'setCharacterCenter',
                id,
                center: e.target.checked ? { x: 0.5, y: 0.5 } : null,
              })}
            />
            位置を指定する
            {provider === 'sd-server' && <span className="chip">ローカル非対応</span>}
          </label>
          {provider === 'sd-server' ? (
            <p className="hint">
              ローカル生成（sd-server）ではキャラクターの座標指定は利用できません（設定は保持され、NovelAI に戻すと再び反映されます）。
            </p>
          ) : (
            <>
              {character.center && (
                <CharacterCenterPicker
                  characterName={name}
                  center={character.center}
                  canvasSize={canvasSize}
                  peers={peerCenters}
                  onChange={(center, mergeKey) => dispatch({
                    type: 'setCharacterCenter',
                    id,
                    center,
                    ...(mergeKey ? { mergeKey } : {}),
                  })}
                />
              )}
              {character.center && (
                <div className="center-grid">
                  <label className="field" htmlFor={`${id}-x`}>
                    <span>横（0 が左、1 が右）</span>
                    <NumberField
                      id={`${id}-x`}
                      value={character.center.x}
                      min={0}
                      max={1}
                      step={0.01}
                      onChange={(v) => dispatch({
                        type: 'setCharacterCenter',
                        id,
                        center: { x: v ?? character.center!.x, y: character.center!.y },
                      })}
                    />
                  </label>
                  <label className="field" htmlFor={`${id}-y`}>
                    <span>縦（0 が上、1 が下）</span>
                    <NumberField
                      id={`${id}-y`}
                      value={character.center.y}
                      min={0}
                      max={1}
                      step={0.01}
                      onChange={(v) => dispatch({
                        type: 'setCharacterCenter',
                        id,
                        center: { x: character.center!.x, y: v ?? character.center!.y },
                      })}
                    />
                  </label>
                </div>
              )}
              {character.center && (
                <p className="hint">位置を指定していないキャラは、この指定があるあいだ中央（0.5, 0.5）で送ります。</p>
              )}
            </>
          )}
        </div>
      </div>

      <div className="category-grid">
        {characterGroups.map((group) => (
          <CategorySection
            key={group.id}
            target={id}
            scopeLabel={name}
            category={group.id}
            title={group.label}
            tags={tags[group.id]}
            groupCategories={group.categories}
            tagsByCategory={tags}
            defaultInsertCategory={group.defaultCategory}
            dispatch={dispatch}
            entries={entries}
            syntax={syntax}
            isKnown={isKnown}
            onCopy={onCopy}
            notify={notify}
            onSaveDictionary={onSaveDictionary}
            quickPicks={group.id === 'subject' ? CHARACTER_KINDS : undefined}
            interactions={group.id === 'pose'}
            onAdded={group.id === 'pose' ? onPoseAdded : undefined}
            filter={filter}
            characters={characterTargets}
            aliasMap={aliasMap}
            draftRef={group.id === 'unclassified' ? unclassifiedDraftRef : getDraftRef?.(group.id)}
            onDraftPresenceChange={group.id === 'unclassified' ? handleUnclassifiedDraftPresenceChange : undefined}
          />
        ))}
      </div>
    </section>
  );
}
