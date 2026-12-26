import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { WeightSyntax, WorkTag, Workspace, WorkspaceCategoryKey } from '../types';
import type { Dictionary } from '../hooks/useDictionary';
import {
  BASE,
  displayedCharacterName,
  MAX_CHARACTERS,
  MAX_ENABLED_CHARACTERS,
  NEGATIVE,
  type WorkspaceAction,
} from '../lib/workspace';
import {
  BASE_CATEGORY_GROUPS,
  CHARACTER_CATEGORY_GROUPS,
  CHARACTER_CATEGORY_KEYS,
  PROMPT_CATEGORY_KEYS,
  UNCLASSIFIED_CATEGORY_GROUP,
} from '../lib/categories';
import { saveCategoriesOpen } from '../lib/categoryOpen';
import { buildPrompt } from '../lib/prompt';
import { buildTagAliasMap, isTagFilterActive, visibleWorkTags, type TagFilter } from '../lib/tagSearch';
import { createTagVectorIndex } from '../lib/tagClassification';
import { normalize } from '../lib/tagText';
import { pairedInteraction } from '../lib/interaction';
import { DEFAULT_GENERATION, type GenerationSettings } from '../lib/generation';
import { CategorySection } from './CategorySection';
import type { TagInputDraft } from './TagInput';
import { NegativePane } from './NegativePane';
import { CharacterCard } from './CharacterCard';
import type { PeerCharacterCenter } from './CharacterCenterPicker';
import { EditorTabs } from './EditorTabs';
import { PresetBar } from './PresetBar';
import { useTagFilterControls } from './TagFilterBar';
import type { PromptSource } from './PromptImportDialog';
import { useDialogs } from './Dialogs';
import type { PresetStore } from '../hooks/usePresets';
import type { UndoExtras } from '../hooks/useTagUndo';
import type { Preset } from '../lib/presets';
import type { EditorSnapshot } from '../lib/editorCommands';
import { useCharacterTabFocus } from '../hooks/useCharacterTabFocus';
import { useEditorSelection } from '../hooks/useEditorSelection';
import { usePngDrop } from '../hooks/usePngDrop';
import { useScrollMemory } from '../hooks/useScrollMemory';
import { useStickyEditorTabs } from '../hooks/useStickyEditorTabs';
import { useTagRegistration } from '../hooks/useTagRegistration';
import { useUnclassifiedSuggestions } from '../hooks/useUnclassifiedSuggestions';

/** ベースの品質でよく使うタグ（公式の Quality Tags と定番）。ボタンで付け外しする。 */
const QUALITY_PICKS = ['masterpiece', 'best quality', 'amazing quality', 'very aesthetic', 'absurdres', 'no text'] as const;

interface Props {
  workspace: Workspace;
  dispatch: (action: WorkspaceAction, extras?: UndoExtras) => void;
  onApplyPresetLoad?: (preset: Preset, current: EditorSnapshot) => void;
  loaded: boolean;
  dictionary: Dictionary;
  syntax: WeightSyntax;
  onCopy: (text: string, label: string) => void;
  notify: (message: string) => void;
  presets: PresetStore;
  onPickPng?: () => void;
  onReadPng?: (source: PromptSource) => void;
  /** 個別指定がないキャラクターに付けるネガティブ。 */
  characterNegative: string;
  onCharacterNegativeChange: (value: string) => void;
  /** プリセットへ保存・復元する生成設定。 */
  generation?: GenerationSettings;
  /** 生成設定と共通キャラネガティブの読み込みが成功している。 */
  settingsReady?: boolean;
  /** 作業状態の読み込みと旧データの移行が終わっている。 */
  workspaceReady?: boolean;
  /** 位置ピッカーの縦横比に使う出力画像サイズ。 */
  canvasSize?: { width: number; height: number };
  /** 編集画面を開いている（false の間は他の画面を表示している）。 */
  shown: boolean;
}

export function Editor({
  workspace,
  dispatch,
  onApplyPresetLoad,
  loaded,
  dictionary,
  syntax,
  onCopy,
  notify,
  presets,
  onPickPng,
  onReadPng,
  characterNegative,
  onCharacterNegativeChange,
  generation = DEFAULT_GENERATION,
  settingsReady = true,
  workspaceReady = true,
  canvasSize,
  shown,
}: Props) {
  const vectorIndex = useMemo(() => createTagVectorIndex(dictionary.entries), [dictionary.entries]);
  const knownTags = vectorIndex.byTag;
  const isKnown = useCallback((tag: string) => knownTags.has(normalize(tag)), [knownTags]);
  const {
    suggestions: baseSuggestions,
  } = useUnclassifiedSuggestions(workspace.base.unclassified, vectorIndex, PROMPT_CATEGORY_KEYS);

  const { upsertFromEditor } = useTagRegistration({
    entries: dictionary.entries,
    save: dictionary.save,
    notify,
  });

  const { characters } = workspace;
  const dialogs = useDialogs();
  const charactersRef = useRef(characters);
  useLayoutEffect(() => {
    charactersRef.current = characters;
  });

  /** キャラ同士の動作を追加したら、まだ対のタグを持っていない相手に付けるか尋ねる。 */
  const offerPair = useCallback(
    async (fromId: string, tag: string) => {
      const pair = pairedInteraction(tag);
      if (!pair) return;
      const key = normalize(pair);
      const others = charactersRef.current
        .map((c, i) => ({ c, name: displayedCharacterName(c, i) }))
        .filter(({ c }) => c.id !== fromId && !c.tags.pose.some((t) => normalize(t.tag) === key))
        // 生成対象のキャラを先に並べる
        .sort((a, b) => Number(b.c.enabled) - Number(a.c.enabled));
      if (others.length === 0) return;
      const target = await dialogs.choose(
        `相手のキャラクターのポーズに「${pair}」を追加しますか？`,
        others.map(({ c, name }, i) => ({ value: c.id, label: `${name}に追加`, primary: i === 0 })),
      );
      if (!target) return;
      dispatch({ type: 'add', target, category: 'pose', tag: pair });
      notify(`${others.find(({ c }) => c.id === target)!.name}に「${pair}」を追加しました`);
    },
    [dialogs, dispatch, notify],
  );

  const enabledCount = characters.filter((c) => c.enabled).length;

  const [tagQuery, setTagQuery] = useState('');
  const [onlyEnabledTags, setOnlyEnabledTags] = useState(false);
  const tagFilter = useMemo<TagFilter>(
    () => ({ query: tagQuery, onlyEnabled: onlyEnabledTags }),
    [tagQuery, onlyEnabledTags],
  );

  const { selected, select } = useEditorSelection(characters.map((c) => c.id), loaded);
  const negativeSelected = selected === NEGATIVE;
  const activeIndex = characters.findIndex((c) => c.id === selected);
  const active = activeIndex >= 0 ? characters[activeIndex] : undefined;
  const activeId = active?.id;
  const peerCenters = useMemo<PeerCharacterCenter[]>(() => {
    if (!activeId) return [];
    const activeCharacters = characters
      .map((c, i) => ({
        c,
        name: displayedCharacterName(c, i),
        hasPrompt: buildPrompt(c.tags, syntax, CHARACTER_CATEGORY_KEYS).length > 0,
      }))
      .filter(({ c, hasPrompt }) => c.enabled && hasPrompt);
    const useCoords = activeCharacters.some(({ c }) => c.center !== undefined);
    return activeCharacters
      .filter(({ c }) => c.id !== activeId)
      .map(({ c, name }) => ({
        id: c.id,
        name,
        ...(c.center ? { center: c.center } : useCoords ? { center: { x: 0.5, y: 0.5 }, autoCenter: true } : {}),
      }));
  }, [characters, activeId, syntax]);
  const handlePoseAdded = useCallback(
    (tag: string) => {
      if (activeId) void offerPair(activeId, tag);
    },
    [activeId, offerPair],
  );
  const paneTarget = negativeSelected ? NEGATIVE : active?.id ?? BASE;
  const promptCategories = active ? CHARACTER_CATEGORY_KEYS : PROMPT_CATEGORY_KEYS;
  const baseUnclassifiedDraftRef = useRef<TagInputDraft>({ text: '', picked: null });
  const [baseUnclassifiedHasDraft, setBaseUnclassifiedHasDraft] = useState(false);
  const charUnclassifiedDraftsRef = useRef(new Map<string, { current: TagInputDraft }>());
  const [charUnclassifiedDraftIds, setCharUnclassifiedDraftIds] = useState<ReadonlySet<string>>(() => new Set());
  const showBaseUnclassified = workspace.base.unclassified.length > 0 || baseUnclassifiedHasDraft;
  const activeCharHasUnclassifiedDraft = activeId !== undefined && charUnclassifiedDraftIds.has(activeId);
  const activeCharUnclassifiedDraftRef = useMemo(() => {
    if (!activeId) return undefined;
    let ref = charUnclassifiedDraftsRef.current.get(activeId);
    if (!ref) {
      ref = { current: { text: '', picked: null } };
      charUnclassifiedDraftsRef.current.set(activeId, ref);
    }
    return ref;
  }, [activeId]);
  const handleCharUnclassifiedDraftChange = useCallback(
    (hasDraft: boolean) => {
      if (!activeId) return;
      setCharUnclassifiedDraftIds((prev) => {
        if (prev.has(activeId) === hasDraft) return prev;
        const next = new Set(prev);
        if (hasDraft) next.add(activeId);
        else next.delete(activeId);
        return next;
      });
    },
    [activeId],
  );

  const paneOpenKeys = useMemo<readonly WorkspaceCategoryKey[]>(() => {
    if (negativeSelected) return ['negative'];
    if (active) {
      const keys = CHARACTER_CATEGORY_GROUPS.map((g) => g.id);
      return active.tags.unclassified.length > 0 || activeCharHasUnclassifiedDraft ? [...keys, 'unclassified'] : keys;
    }
    const keys = BASE_CATEGORY_GROUPS.map((g) => g.id);
    return showBaseUnclassified ? [...keys, 'unclassified'] : keys;
  }, [negativeSelected, active, activeCharHasUnclassifiedDraft, showBaseUnclassified]);

  const baseGroups = useMemo(
    () =>
      showBaseUnclassified
        ? [...BASE_CATEGORY_GROUPS, UNCLASSIFIED_CATEGORY_GROUP]
        : BASE_CATEGORY_GROUPS,
    [showBaseUnclassified],
  );

  const aliasMap = useMemo(() => buildTagAliasMap(dictionary.entries), [dictionary.entries]);
  const characterTargets = useMemo(
    () => characters.map((c, i) => ({ id: c.id, label: `${i + 1}. ${displayedCharacterName(c, i)}` })),
    [characters],
  );
  const paneTagLists: WorkTag[][] = negativeSelected
    ? [workspace.negative]
    : promptCategories.map((key) => (active ? active.tags[key] : workspace.base[key]));
  const matchCount = isTagFilterActive(tagFilter)
    ? paneTagLists.reduce((sum, tags) => sum + visibleWorkTags(tags, tagFilter, aliasMap).length, 0)
    : null;

  const { tabsRef, tabsStuck } = useStickyEditorTabs();
  const filterControls = useTagFilterControls({
    filter: tagFilter,
    matchCount,
    onQueryChange: setTagQuery,
    onOnlyEnabledChange: setOnlyEnabledTags,
    onExpandAll: () => saveCategoriesOpen(paneTarget, paneOpenKeys, true),
    onCollapseAll: () => saveCategoriesOpen(paneTarget, paneOpenKeys, false),
  });

  // ベース・ネガティブ・各キャラごとにスクロール位置を覚え、タブを切り替えたときや他の画面から戻ったときに戻す
  useScrollMemory(selected, shown, tabsRef);

  const id = useId();
  const { tabRefs, dispatchForCard } = useCharacterTabFocus(characters, selected, dispatch);
  const panelId = `${id}-panel`;

  const { dragging, dropProps } = usePngDrop({
    enabled: !!onPickPng && !!onReadPng,
    onDropFile: (source) => onReadPng?.(source),
    onMultipleFiles: () => notify('PNG を1枚ずつドロップしてください'),
  });

  return (
    <div className={`editor${dragging ? ' is-dragging' : ''}`} aria-busy={!loaded} {...dropProps}>
      <PresetBar
        store={presets}
        workspace={workspace}
        dispatch={dispatch}
        onApplyPresetLoad={onApplyPresetLoad}
        notify={notify}
        generation={generation}
        characterNegativePrompt={characterNegative}
        settingsReady={settingsReady}
        workspaceReady={workspaceReady}
        onPickPng={onPickPng}
      />

      <EditorTabs
        idPrefix={id}
        panelId={panelId}
        paneTarget={paneTarget}
        activeCharacterId={active?.id}
        negativeSelected={negativeSelected}
        characters={characters}
        enabledCount={enabledCount}
        tabsRef={tabsRef}
        tabsStuck={tabsStuck}
        tabRefs={tabRefs}
        onSelect={select}
        onToggleCharacter={(characterId) => dispatch({ type: 'toggleCharacter', id: characterId })}
        onAddCharacter={() => dispatch({ type: 'addCharacter' })}
        actions={filterControls.actions}
        searchSlot={filterControls.searchSlot}
      />

      <div id={panelId} role="tabpanel" aria-labelledby={`${id}-tab-${paneTarget}`}>
        {negativeSelected ? (
          <NegativePane
            tags={workspace.negative}
            dispatch={dispatch}
            entries={dictionary.entries}
            syntax={syntax}
            isKnown={isKnown}
            onCopy={onCopy}
            notify={notify}
            onSaveDictionary={upsertFromEditor}
            characterNegative={characterNegative}
            onCharacterNegativeChange={onCharacterNegativeChange}
            filter={tagFilter}
            aliasMap={aliasMap}
          />
        ) : active ? (
          <CharacterCard
            key={`character-${active.id}`}
            character={active}
            index={activeIndex}
            count={characters.length}
            dispatch={dispatchForCard}
            entries={dictionary.entries}
            syntax={syntax}
            isKnown={isKnown}
            onCopy={onCopy}
            notify={notify}
            onSaveDictionary={upsertFromEditor}
            sharedNegative={characterNegative}
            onPoseAdded={handlePoseAdded}
            filter={tagFilter}
            enabledCount={enabledCount}
            canvasSize={canvasSize}
            peerCenters={peerCenters}
            characterTargets={characterTargets}
            aliasMap={aliasMap}
            unclassifiedDraftRef={activeCharUnclassifiedDraftRef}
            unclassifiedHasDraft={activeCharHasUnclassifiedDraft}
            onUnclassifiedDraftPresenceChange={handleCharUnclassifiedDraftChange}
          />
        ) : (
          <div className="category-grid editor-pane">
            {baseGroups.map((group) => (
              <CategorySection
                key={group.id}
                target={BASE}
                category={group.id}
                title={group.label}
                tags={workspace.base[group.id]}
                groupCategories={group.categories}
                tagsByCategory={workspace.base}
                defaultInsertCategory={group.defaultCategory}
                dispatch={dispatch}
                entries={dictionary.entries}
                syntax={syntax}
                isKnown={isKnown}
                onCopy={onCopy}
                notify={notify}
                onSaveDictionary={upsertFromEditor}
                quickPicks={group.id === 'quality' ? QUALITY_PICKS : undefined}
                quickPicksMode="many"
                suggestedCategories={group.id === 'unclassified' ? baseSuggestions : undefined}
                filter={tagFilter}
                characters={characterTargets}
                aliasMap={aliasMap}
                draftRef={group.id === 'unclassified' ? baseUnclassifiedDraftRef : undefined}
                onDraftPresenceChange={group.id === 'unclassified' ? setBaseUnclassifiedHasDraft : undefined}
              />
            ))}
          </div>
        )}
      </div>

      <p className="hint editor-footer-hint tabular-nums">
        保存 {characters.length}/{MAX_CHARACTERS} · 生成対象 {enabledCount}/{MAX_ENABLED_CHARACTERS}
      </p>
    </div>
  );
}
