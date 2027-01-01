import { describe, expect, it } from 'vitest';
import {
  buildLocalPromptFromWorkspace,
  convertNovelAIPromptsToLocal,
  escapeLocalPromptTag,
  formatLocalTag,
  type LocalPromptModel,
} from '../src/lib/localPrompt';
import { buildCharacterPrompts, buildPrompt, formatTag, prefixFurryDataset } from '../src/lib/prompt';
import { emptyGroups, emptyWorkspace, newCharacter } from '../src/lib/workspace';
import type { WorkTag } from '../src/types';

const tag = (t: string, enabled = true, weight = 1): WorkTag => ({ id: t, tag: t, enabled, weight });

describe('escapeLocalPromptTag / formatLocalTag', () => {
  it('parse_prompt_attention の特殊文字をエスケープする', () => {
    expect(escapeLocalPromptTag('hatsune miku (vocaloid)')).toBe('hatsune miku \\(vocaloid\\)');
    expect(escapeLocalPromptTag('a\\b [c]')).toBe('a\\\\b \\[c\\]');
  });

  it.each<LocalPromptModel>(['sdxl', 'anima'])('%s 向けに正の重み・通常重み・0以下を変換する', (model) => {
    expect(formatLocalTag('1girl', 1, model)).toBe('1girl');
    expect(formatLocalTag('blue eyes', 1.2, model)).toBe('(blue eyes:1.2)');
    expect(formatLocalTag('hat', 0.85, model)).toBe('(hat:0.85)');
    expect(formatLocalTag('miku (vocaloid)', 1.15, model)).toBe('(miku \\(vocaloid\\):1.15)');
    expect(formatLocalTag('zero', 0, model)).toBe('');
    expect(formatLocalTag('neg', -1, model)).toBe('');
    expect(formatLocalTag('   ', 1.2, model)).toBe('');
  });
});

describe('buildLocalPromptFromWorkspace', () => {
  it.each<LocalPromptModel>(['sdxl', 'anima'])(
    '%s: ON タグを順序どおりに出力し、OFF・空入力・負の重み・複数キャラ（座標なし）を扱う',
    (model) => {
      const ws = emptyWorkspace();
      ws.base.quality = [tag('masterpiece', true, 1), tag('disabled_q', false, 1.5)];
      ws.base.subject = [
        tag('1girl', true, 1.2),
        tag('hat', true, -1),
        tag('glasses', true, -1.5),
        tag('zero_tag', true, 0),
      ];
      ws.base.background = [tag('sunset (sky)', true, 0.9)];
      ws.negative = [
        tag('lowres', true, 1),
        tag('bad hands', true, 1.3),
        tag('off_neg', false, 1.5),
        tag('neg_zero', true, 0),
        tag('neg_minus', true, -1),
      ];

      const c1 = newCharacter(0);
      c1.enabled = true;
      c1.center = { x: 0.2, y: 0.8 };
      c1.tags.subject = [tag('fox girl', true, 1.1), tag('tail', false, 1.2)];
      c1.tags.outfit = [tag('kimono', true, 1), tag('weapon', true, -0.8)];
      c1.negative = '1.2::blurry::, {extra limbs}';

      const c2 = newCharacter(1);
      c2.enabled = false;
      c2.tags.subject = [tag('ignored_char', true, 1.3)];
      c2.negative = 'ignored_neg';

      const c3 = newCharacter(2);
      c3.enabled = true;
      c3.center = { x: 0.8, y: 0.5 };
      c3.tags.subject = [tag('wolf boy', true, 0.95)];
      c3.negative = '';

      const c4Empty = newCharacter(3);
      c4Empty.enabled = true;
      c4Empty.tags.subject = [tag('all_off', false, 1)];
      c4Empty.negative = 'should_not_appear';

      ws.characters = [c1, c2, c3, c4Empty];

      const result = buildLocalPromptFromWorkspace(ws, model);
      expect(result.prompt).toBe(
        'masterpiece, (1girl:1.2), (sunset \\(sky\\):0.9), (fox girl:1.1), kimono, (wolf boy:0.95)',
      );
      expect(result.negativePrompt).toBe(
        'lowres, (bad hands:1.3), (blurry:1.2), (extra limbs:1.05), hat, (glasses:1.5), (weapon:0.8)',
      );
      // 座標や fur dataset 自動付与が混入しない
      expect(result.prompt).not.toContain('0.2');
      expect(result.prompt).not.toContain('fur dataset');

      // ワークスペースの編集状態自体は破壊されない
      expect(ws.base.subject[1]?.weight).toBe(-1);
      expect(ws.characters[0]?.center).toEqual({ x: 0.2, y: 0.8 });
    },
  );

  it.each<LocalPromptModel>(['sdxl', 'anima'])('%s: 空のワークスペースでは空文字を返す', (model) => {
    const ws = emptyWorkspace();
    ws.negative = [];
    expect(buildLocalPromptFromWorkspace(ws, model)).toEqual({
      prompt: '',
      negativePrompt: '',
    });
  });

  it('ON キャラクターの上限（6人）を守る', () => {
    const ws = emptyWorkspace();
    ws.negative = [];
    ws.characters = Array.from({ length: 8 }, (_, i) => {
      const c = newCharacter(i);
      c.enabled = true;
      c.tags.subject = [tag(`char_${i}`, true, 1)];
      return c;
    });
    const result = buildLocalPromptFromWorkspace(ws, 'sdxl');
    expect(result.prompt).toBe('char_0, char_1, char_2, char_3, char_4, char_5');
  });
});

describe('convertNovelAIPromptsToLocal', () => {
  it.each<LocalPromptModel>(['sdxl', 'anima'])(
    '%s: 数値重み・波括弧・角括弧・グループ重み・負の重み・複数キャラを変換する',
    (model) => {
      const result = convertNovelAIPromptsToLocal(
        {
          prompt: 'masterpiece, 1.2::1girl, blue eyes::, {smile}, {{sparkle}}, [shadow], -1::hat::, 0::skip::',
          negative: 'lowres, {bad anatomy}, -1::ignored_neg::',
          characters: [
            {
              prompt: '1.15::fox ears::, -1.2::glasses::',
              negative: '1.1::mutated hands::',
              center: { x: 0.3, y: 0.7 },
            },
            {
              prompt: '   ',
              negative: 'unused_char_neg',
            },
          ],
        },
        model,
      );

      expect(result.prompt).toBe(
        'masterpiece, (1girl:1.2), (blue eyes:1.2), (smile:1.05), (sparkle:1.1), (shadow:0.95), (fox ears:1.15)',
      );
      expect(result.negativePrompt).toBe(
        'lowres, (bad anatomy:1.05), (mutated hands:1.1), hat, (glasses:1.2)',
      );
      expect(result.prompt).not.toContain('fur dataset');
    },
  );

  it('空入力では空文字を返す', () => {
    expect(convertNovelAIPromptsToLocal({ prompt: '   ', negative: '', characters: [] }, 'anima')).toEqual({
      prompt: '',
      negativePrompt: '',
    });
  });

  it('既存の NovelAI 出力関数（formatTag / buildPrompt / buildCharacterPrompts / prefixFurryDataset）は維持される', () => {
    const groups = emptyGroups();
    groups.subject = [tag('1girl', true, 1.2), tag('hat', true, -1), tag('off', false, 1)];
    expect(formatTag('smile', 1.05, 'brace')).toBe('{smile}');
    expect(buildPrompt(groups, 'numeric')).toBe('1.2::1girl::, -1::hat::');
    expect(prefixFurryDataset('1girl')).toBe('fur dataset, 1girl');

    const c = newCharacter(0);
    c.enabled = true;
    c.center = { x: 0.25, y: 0.75 };
    c.tags.subject = [tag('wolf', true, 1.05)];
    expect(buildCharacterPrompts([c], 'brace')).toEqual([
      {
        id: c.id,
        name: c.name,
        prompt: '{wolf}',
        center: { x: 0.25, y: 0.75 },
      },
    ]);
  });
});
