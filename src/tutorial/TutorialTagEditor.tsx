import { useEffect, useMemo, useState } from 'react';
import type { DictEntry, PromptCategoryKey, WeightSyntax, Workspace } from '../types';
import { TagInput } from '../components/TagInput';
import { TagRow } from '../components/TagRow';
import { categoryLabel } from '../lib/categories';
import { buildCharacterPrompts, buildPrompt, formatTag } from '../lib/prompt';
import { normalize } from '../lib/tagText';
import { BASE, type WorkspaceAction } from '../lib/workspace';
import type { CoachFeedback, TutorialStepId } from './tutorialData';

interface Props {
  stepId: TutorialStepId;
  workspace: Workspace;
  entries: DictEntry[];
  sampleLoaded: boolean;
  syntax: WeightSyntax;
  onLoadSample: () => void;
  onDispatch: (action: WorkspaceAction) => void;
  onFeedback: (fb: CoachFeedback) => void;
  onNotify: (msg: string) => void;
}

const BASE_DISPLAY_CATEGORIES: readonly PromptCategoryKey[] = ['quality', 'subject', 'background'];
const CHAR_DISPLAY_CATEGORIES: readonly PromptCategoryKey[] = ['subject', 'appearance', 'outfit', 'pose'];

export function TutorialTagEditor({
  stepId,
  workspace,
  entries,
  sampleLoaded,
  syntax,
  onLoadSample,
  onDispatch,
  onFeedback,
  onNotify,
}: Props) {
  const [activePane, setActivePane] = useState<'base' | 'character'>(
    stepId === 'editor-toggle-hat' ? 'character' : 'base',
  );
  const character = workspace.characters[0];

  useEffect(() => {
    if (stepId === 'editor-toggle-hat' && character) {
      setActivePane('character');
    } else if (
      stepId === 'editor-add-background' ||
      stepId === 'editor-adjust-weight' ||
      stepId === 'editor-load-sample'
    ) {
      setActivePane('base');
    }
  }, [stepId, character]);

  const pane = activePane === 'character' && !character ? 'base' : activePane;

  const aliasMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of entries) {
      const key = normalize(e.tag);
      if (!map.has(key) && e.alias) map.set(key, e.alias);
    }
    return map;
  }, [entries]);

  const backgroundEntries = useMemo(
    () => entries.filter((e) => e.category === 'background'),
    [entries],
  );

  const currentBasePrompt = useMemo(() => buildPrompt(workspace.base, syntax), [workspace.base, syntax]);
  const currentCharPrompt = useMemo(
    () => buildCharacterPrompts(workspace.characters, syntax)[0]?.prompt ?? '',
    [workspace.characters, syntax],
  );

  const handleBaseAdd = (tag: string, weight: number) => {
    const normalized = normalize(tag);
    const alreadyEnabled = workspace.base.background.some(
      (t) => t.enabled && normalize(t.tag) === normalized,
    );
    if (alreadyEnabled) {
      onNotify(`「${tag}」はすでに入っています。別の背景タグ（例: sunset）を選んでください`);
      return;
    }
    const before = currentBasePrompt || '（空）';
    onDispatch({ type: 'add', target: BASE, category: 'background', tag, weight });
    const addedText = formatTag(tag, weight, syntax);
    const after = currentBasePrompt ? `${currentBasePrompt}, ${addedText}` : addedText;
    onFeedback({
      action: `ベースに背景タグ「${tag}」を追加しました`,
      before,
      after,
      point: '日本語で検索して選ぶと、辞書に紐づく英語タグがカテゴリへ自動分類され、プロンプトとイラストへ即座に反映されます。',
    });
    onNotify('背景タグを追加しました。カテゴリとプロンプトの変化を確認してください');
  };

  const handleToggle = (target: typeof BASE | string, category: PromptCategoryKey, id: string) => {
    const isBase = target === BASE;
    const list = isBase ? workspace.base[category] : (character?.tags[category] ?? []);
    const item = list.find((t) => t.id === id);
    if (!item) return;
    const nextEnabled = !item.enabled;
    const before = isBase ? currentBasePrompt : currentCharPrompt;
    const nextList = list.map((t) => (t.id === id ? { ...t, enabled: nextEnabled } : t));
    const after = isBase
      ? buildPrompt({ ...workspace.base, [category]: nextList }, syntax)
      : character
        ? buildPrompt({ ...character.tags, [category]: nextList }, syntax)
        : '';

    onDispatch({ type: 'toggle', target, category, id });
    onFeedback({
      action: `${isBase ? 'ベース' : character?.name ?? 'キャラ'}の「${item.tag}」を ${nextEnabled ? 'ON' : 'OFF'} にしました`,
      before: before || '（空）',
      after: after || '（空）',
      point: nextEnabled
        ? 'ON にすると、再びプロンプトと生成対象に含まれます。'
        : 'OFF にしてもタグ自体は削除されず編集欄に残るため、後でチェックを入れ直すだけで再適用できます。',
    });
    if (!nextEnabled && item.tag.toLowerCase() === 'hat') {
      onNotify('帽子タグを OFF にしました（編集欄に残ったままプロンプトから外れます）');
    }
  };

  const handleWeight = (target: typeof BASE | string, category: PromptCategoryKey, id: string, weight: number) => {
    const isBase = target === BASE;
    const list = isBase ? workspace.base[category] : (character?.tags[category] ?? []);
    const item = list.find((t) => t.id === id);
    if (!item || item.weight === weight) return;
    const beforeFormatted = formatTag(item.tag, item.weight, syntax);
    const afterFormatted = formatTag(item.tag, weight, syntax);
    onDispatch({ type: 'setWeight', target, category, id, weight });
    onFeedback({
      action: `「${item.tag}」の重みを ${item.weight.toFixed(1)} → ${weight.toFixed(1)} に変更しました`,
      before: beforeFormatted,
      after: afterFormatted,
      point: '重みを変えると現在の強調記法（数値 / 波括弧）に合わせて自動整形されます。イラストの夕焼け表現も変化します。',
    });
    onNotify(`「${item.tag}」の重みを ${weight.toFixed(1)} に変更しました`);
  };

  const handleEdit = (target: typeof BASE | string, category: PromptCategoryKey, id: string, nextTag: string) => {
    const trimmed = nextTag.trim();
    if (!trimmed) return 'タグ名を入力してください';
    onDispatch({ type: 'setTag', target, category, id, tag: trimmed });
    onFeedback({
      action: `タグを「${trimmed}」に編集しました`,
      before: '編集前のタグ',
      after: trimmed,
      point: '個別のタグ名をその場で書き換えて微調整できます。',
    });
    return null;
  };

  const handleRemove = (target: typeof BASE | string, category: PromptCategoryKey, id: string) => {
    const isBase = target === BASE;
    const list = isBase ? workspace.base[category] : (character?.tags[category] ?? []);
    const item = list.find((t) => t.id === id);
    onDispatch({ type: 'remove', target, category, id });
    if (item) {
      onFeedback({
        action: `「${item.tag}」を削除しました`,
        before: item.tag,
        after: '（削除済み）',
        point: '一時的に外したいだけなら削除ではなくチェックの OFF を使うと、すぐ戻せて便利です。',
      });
    }
  };

  if (!sampleLoaded || stepId === 'editor-load-sample') {
    return (
      <div className="tutorial-empty-editor card">
        <div className="tutorial-panel-head">
          <strong>タグ編集ペイン（練習用）</strong>
          <span className="tutorial-badge">実物コンポーネント再利用</span>
        </div>
        <p className="hint">
          {sampleLoaded
            ? '見本のタグと辞書をもう一度読み込み直して、この場面を最初から試せます。'
            : 'まだタグと辞書が入っていません。まず「タグの例と辞書を読み込む」を押して見本を読み込みましょう。'}
        </p>
        <div data-coach-target="load-sample-btn" className="tutorial-target-wrap">
          <button
            type="button"
            className={`btn btn-primary${stepId === 'editor-load-sample' ? ' is-spotlight' : ''}`}
            onClick={onLoadSample}
          >
            タグの例と辞書を読み込む
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="tutorial-real-editor">
      <div className="editor-tabs tutorial-editor-tabs" role="tablist" aria-label="編集対象の切り替え">
        <button
          type="button"
          role="tab"
          aria-selected={pane === 'base'}
          className={`editor-tab${pane === 'base' ? ' is-active' : ''}`}
          onClick={() => setActivePane('base')}
        >
          ベース
        </button>
        {character && (
          <button
            type="button"
            role="tab"
            aria-selected={pane === 'character'}
            className={`editor-tab${pane === 'character' ? ' is-active' : ''}${
              stepId === 'editor-toggle-hat' && pane !== 'character' ? ' is-spotlight' : ''
            }`}
            onClick={() => setActivePane('character')}
          >
            {character.name}
          </button>
        )}
      </div>

      {pane === 'base' ? (
        <div className="tutorial-pane-body">
          <div
            data-coach-target="tag-input-box"
            className={stepId === 'editor-add-background' ? 'tutorial-spotlight-box' : 'tutorial-input-wrap'}
          >
            <TagInput
              category="background"
              label="ベースに背景タグを追加（日本語で検索）"
              placeholder="例: 夕焼け / 街並み"
              entries={backgroundEntries}
              onAdd={(tag, weight) => handleBaseAdd(tag, weight)}
              onPick={(tag, weight) => handleBaseAdd(tag, weight)}
            />
          </div>

          <div className="category-grid tutorial-category-grid">
            {BASE_DISPLAY_CATEGORIES.map((category) => {
              const items = workspace.base[category];
              const isWeightCategory = stepId === 'editor-adjust-weight' && category === 'background';
              return (
                <section
                  key={category}
                  data-coach-target={isWeightCategory ? 'weight-control-row' : undefined}
                  className={`card category-card${isWeightCategory ? ' is-spotlight' : ''}`}
                >
                  <header className="category-head">
                    <h3>{categoryLabel(category)}</h3>
                    <span className="tutorial-cat-count">{items.length}</span>
                  </header>
                  <ul className="tag-list">
                    {items.map((t) => (
                      <TagRow
                        key={t.id}
                        tag={t}
                        aliases={aliasMap.get(normalize(t.tag))}
                        onToggle={(id) => handleToggle(BASE, category, id)}
                        onWeight={(id, w) => handleWeight(BASE, category, id, w)}
                        onEdit={(id, next) => handleEdit(BASE, category, id, next)}
                        onRemove={(id) => handleRemove(BASE, category, id)}
                      />
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </div>
      ) : character ? (
        <div className="tutorial-pane-body">
          <div className="category-grid tutorial-category-grid">
            {CHAR_DISPLAY_CATEGORIES.map((category) => {
              const items = character.tags[category];
              const isHatCategory = stepId === 'editor-toggle-hat' && category === 'outfit';
              return (
                <section
                  key={category}
                  data-coach-target={isHatCategory ? 'hat-toggle-row' : undefined}
                  className={`card category-card${isHatCategory ? ' is-spotlight' : ''}`}
                >
                  <header className="category-head">
                    <h3>
                      {categoryLabel(category)}（{character.name}）
                    </h3>
                    <span className="tutorial-cat-count">{items.length}</span>
                  </header>
                  <ul className="tag-list">
                    {items.map((t) => (
                      <TagRow
                        key={t.id}
                        tag={t}
                        aliases={aliasMap.get(normalize(t.tag))}
                        onToggle={(id) => handleToggle(character.id, category, id)}
                        onWeight={(id, w) => handleWeight(character.id, category, id, w)}
                        onEdit={(id, next) => handleEdit(character.id, category, id, next)}
                        onRemove={(id) => handleRemove(character.id, category, id)}
                      />
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
