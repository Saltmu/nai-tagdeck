import { Fragment } from 'react';
import type { LocalPromptResult } from '../lib/localPrompt';
import type { GenerationMode } from '../lib/novelai';
import {
  PROMPT_TOKEN_ESTIMATE_NOTE,
  formatPromptMetrics,
  measurePrompt,
  prefixFurryDataset,
  promptTokenWarning,
  type CharacterPrompt,
} from '../lib/prompt';
import type { GenerationProviderId, LocalPromptModel, WeightSyntax } from '../types';

export function PromptMetrics({ text, warn = false }: { text: string; warn?: boolean }) {
  const metrics = measurePrompt(text);
  if (metrics.chars === 0) return null;
  const warning = warn ? promptTokenWarning(metrics.estimatedTokens) : null;
  return (
    <span className={warning ? 'preview-metrics is-warning' : 'preview-metrics'} title={warning ?? undefined}>
      {formatPromptMetrics(metrics)}
    </span>
  );
}

export function PromptMetricsWarning({ text, warn = false }: { text: string; warn?: boolean }) {
  if (!warn) return null;
  const warning = promptTokenWarning(measurePrompt(text).estimatedTokens);
  if (!warning) return null;
  return <p className="hint">{warning}</p>;
}

interface Props {
  basePrompt: string;
  characterPrompts: CharacterPrompt[];
  syntax: WeightSyntax;
  onSyntaxChange: (syntax: WeightSyntax) => void;
  onCopy: (text: string, label: string) => void;
  /** ネガティブのタグから組み立てた文面。 */
  negativePrompt: string;
  /** 未指定はアニメ。ケモノのときだけ、送信時と同じ `fur dataset` をベース先頭に付ける。 */
  mode?: GenerationMode;
  /**
   * 個別ネガティブを持たないキャラに使う共通文面。
   * 未指定のときは共通分を出さない（個別ネガティブがあるキャラだけ出す）。
   */
  characterNegative?: string;
  /** 生成先プロバイダ。ローカル時は変換後の単一プロンプトを表示する。 */
  provider?: GenerationProviderId;
  /** ローカル生成時のモデル種別。 */
  localModel?: LocalPromptModel;
  /** ローカル生成時の変換済みプロンプト。 */
  localPrompt?: LocalPromptResult;
}

export function PromptPreview({
  basePrompt,
  characterPrompts,
  syntax,
  onSyntaxChange,
  onCopy,
  negativePrompt,
  mode = 'anime',
  characterNegative,
  provider = 'novelai',
  localModel = 'sdxl',
  localPrompt,
}: Props) {
  if (provider === 'sd-server') {
    const modelLabel = localModel === 'anima' ? 'Anima' : 'SDXL';
    const shownPrompt = localPrompt?.prompt ?? basePrompt;
    const shownNegative = localPrompt?.negativePrompt ?? negativePrompt;
    return (
      <div className="preview">
        <div>
          <p className="hint">
            ローカル生成（sd-server / {modelLabel}）向けに <code>(tag:weight)</code> 形式の単一プロンプトへ変換して送信します。キャラクターのタグは末尾に結合され、座標指定は使いません。
          </p>
          <dl className="preview-list">
            <div className="preview-item">
              <dt>
                プロンプト（{modelLabel}）
                <PromptMetrics text={shownPrompt} />
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={!shownPrompt}
                  onClick={() => onCopy(shownPrompt, 'ローカル用プロンプト')}
                >
                  コピー
                </button>
              </dt>
              <dd>
                <output className={`preview-text${shownPrompt ? '' : ' is-empty'}`}>
                  {shownPrompt || 'ONのタグがありません'}
                </output>
              </dd>
            </div>
            <div className="preview-item preview-negative">
              <dt>
                ネガティブ（{modelLabel}）
                <PromptMetrics text={shownNegative} />
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={!shownNegative}
                  onClick={() => onCopy(shownNegative, 'ローカル用ネガティブ')}
                >
                  コピー
                </button>
              </dt>
              <dd>
                <output className={`preview-text${shownNegative ? '' : ' is-empty'}`}>
                  {shownNegative || 'ネガティブなし（編集の「ネガティブ」タブで追加できます）'}
                </output>
              </dd>
            </div>
          </dl>
        </div>
      </div>
    );
  }

  // ベースもキャラも空のケモノは生成しない。そのときは fur dataset だけを出さない。
  const shownBase = mode === 'furry' && (basePrompt || characterPrompts.length > 0)
    ? prefixFurryDataset(basePrompt)
    : basePrompt;
  return (
    <div className="preview">
      <div>
        <label className="inline-field">
          <span>強調の記法</span>
          <select value={syntax} onChange={(e) => onSyntaxChange(e.target.value as WeightSyntax)}>
            <option value="numeric">1.2::tag::</option>
            <option value="brace">{'{tag} / [tag]'}</option>
          </select>
        </label>
        <dl className="preview-list">
          <div className="preview-item">
            <dt>
              ベース
              <PromptMetrics text={shownBase} warn />
              <button
                type="button"
                className="btn btn-small"
                disabled={!shownBase}
                onClick={() => onCopy(shownBase, characterPrompts.length ? 'ベース' : 'プロンプト全体')}
              >
                コピー
              </button>
            </dt>
            <dd>
              <output className={`preview-text${shownBase ? '' : ' is-empty'}`}>
                {shownBase || 'ONのタグがありません'}
              </output>
              <PromptMetricsWarning text={shownBase} warn />
            </dd>
          </div>
          {characterPrompts.map((c) => {
            const negative = c.negative !== undefined ? c.negative : characterNegative;
            const showNegative = c.negative !== undefined || characterNegative !== undefined;
            return (
              <Fragment key={c.id}>
                <div className="preview-item">
                  <dt>
                    {c.name}
                    <PromptMetrics text={c.prompt} />
                    <button type="button" className="btn btn-small" onClick={() => onCopy(c.prompt, c.name)}>
                      コピー
                    </button>
                  </dt>
                  <dd>
                    <output className="preview-text">{c.prompt}</output>
                    {c.center && (
                      <p className="hint">位置　横 {c.center.x}、縦 {c.center.y}</p>
                    )}
                    <PromptMetricsWarning text={c.prompt} />
                  </dd>
                </div>
                {showNegative && (
                  <div className="preview-item preview-negative">
                    <dt>
                      {c.name}のネガティブ
                      <PromptMetrics text={negative ?? ''} />
                      <button
                        type="button"
                        className="btn btn-small"
                        disabled={!negative}
                        onClick={() => onCopy(negative ?? '', `${c.name}のネガティブ`)}
                      >
                        コピー
                      </button>
                    </dt>
                    <dd>
                      <output className={`preview-text${negative ? '' : ' is-empty'}`}>
                        {negative || 'ネガティブなし'}
                      </output>
                      <PromptMetricsWarning text={negative ?? ''} />
                    </dd>
                  </div>
                )}
              </Fragment>
            );
          })}
          <div className="preview-item preview-negative">
            <dt>
              ネガティブ
              <PromptMetrics text={negativePrompt} />
              <button
                type="button"
                className="btn btn-small"
                disabled={!negativePrompt}
                onClick={() => onCopy(negativePrompt, 'ネガティブ')}
              >
                コピー
              </button>
            </dt>
            <dd>
              <output className={`preview-text${negativePrompt ? '' : ' is-empty'}`}>
                {negativePrompt || 'ネガティブなし（編集の「ネガティブ」タブで追加できます）'}
              </output>
              <PromptMetricsWarning text={negativePrompt} />
            </dd>
          </div>
        </dl>
        {syntax === 'brace' && (
          <p className="hint">マイナスや 0 の重みは括弧で表せないため、そのタグだけ数値の記法で出力します。</p>
        )}
        <p className="hint">{PROMPT_TOKEN_ESTIMATE_NOTE}</p>
      </div>
    </div>
  );
}
