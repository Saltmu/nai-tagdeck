import { useEffect, useId } from 'react';
import type { TokenState } from '../hooks/useToken';
import type { AnlasState } from '../hooks/useAnlas';
import { V5UsageCard } from './AnlasBalance';
import { TokenSettings } from './TokenSettings';
import { BackupCard } from './BackupCard';
import type { Backup, BackupImportMode } from '../lib/backup';
import { BookIcon, NextIcon } from './icons';
import { DangerZone } from './DangerZone';
import { tutorialUrl, type TutorialSceneId } from '../lib/tutorialLinks';
import { NSFW_MODEL_OPTIONS } from '../lib/nsfwCheck';
import { DEFAULT_SD_SERVER_URL, normalizeSdServerBaseUrl } from '../lib/sdServer';
import type { GenerationProviderId, LocalPromptModel, NsfwModelId, ThemePreference } from '../types';

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string; hint: string }> = [
  { value: 'system', label: 'システム連動', hint: 'OS の設定に合わせます' },
  { value: 'light', label: 'ライト', hint: '常に明るい配色にします' },
  { value: 'dark', label: 'ダーク', hint: '常に暗い配色にします' },
];

const PROVIDER_OPTIONS: Array<{ value: GenerationProviderId; label: string; hint: string }> = [
  { value: 'novelai', label: 'NovelAI', hint: 'NovelAI V5 API へ直接送信して生成します（トークン必要）' },
  { value: 'sd-server', label: 'ローカル（sd-server）', hint: '手元の stable-diffusion.cpp（sd-server）へ直接送信して生成します（トークン不要）' },
];

const LOCAL_MODEL_OPTIONS: Array<{ value: LocalPromptModel; label: string; hint: string }> = [
  { value: 'sdxl', label: 'SDXL', hint: 'SDXL 系モデル向け（既定サンプラー: euler_a / CFG 目安: 5）' },
  { value: 'anima', label: 'Anima', hint: 'Anima 系モデル向け（既定サンプラー: euler / CFG 目安: 4）' },
];

function validateSdServerUrl(rawUrl: string): string | null {
  try {
    normalizeSdServerBaseUrl(rawUrl);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : 'sd-server の接続先 URL を確認してください';
  }
}

interface Props {
  token: TokenState;
  /** Anlas 残高の表示状態。渡さないときは詳細を出さない。 */
  anlas?: AnlasState;
  notify: (message: string) => void;
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  generationProvider?: GenerationProviderId;
  onGenerationProviderChange?: (provider: GenerationProviderId) => void;
  sdServerUrl?: string;
  onSdServerUrlChange?: (url: string) => void;
  localModel?: LocalPromptModel;
  onLocalModelChange?: (model: LocalPromptModel) => void;
  getBackup: () => Backup;
  onImportBackup: (data: Backup, mode?: BackupImportMode) => Promise<void>;
  onResetAll: () => void;
  onShowFirstRun: () => void;
  firstRunDisabled: boolean;
  backupImportDisabled?: boolean;
  reloadCount?: number;
  onOpenDictionary?: () => void;
  dictionaryCount?: number;
  nsfwCheckEnabled?: boolean;
  onNsfwCheckEnabledChange?: (enabled: boolean) => void;
  nsfwModel?: NsfwModelId;
  onNsfwModelChange?: (model: NsfwModelId) => void;
  scrollToDisclaimer?: boolean;
  onDisclaimerScrolled?: () => void;
  onStartTutorial?: (options?: { scene?: TutorialSceneId; showList?: boolean }) => void;
  /** チュートリアル中はトークン設定以外のセクションを操作不可にする。 */
  tutorialMode?: boolean;
}

export function SettingsView({
  token,
  anlas,
  notify,
  theme,
  onThemeChange,
  generationProvider = 'novelai',
  onGenerationProviderChange,
  sdServerUrl = DEFAULT_SD_SERVER_URL,
  onSdServerUrlChange,
  localModel = 'sdxl',
  onLocalModelChange,
  getBackup,
  onImportBackup,
  onResetAll,
  onShowFirstRun,
  firstRunDisabled,
  backupImportDisabled = false,
  reloadCount = 0,
  onOpenDictionary,
  dictionaryCount,
  nsfwCheckEnabled = true,
  onNsfwCheckEnabledChange,
  nsfwModel = 'MobileNetV2',
  onNsfwModelChange,
  scrollToDisclaimer = false,
  onDisclaimerScrolled,
  onStartTutorial,
  tutorialMode = false,
}: Props) {
  const id = useId();
  const isLocal = generationProvider === 'sd-server';
  const sdServerUrlError = isLocal ? validateSdServerUrl(sdServerUrl) : null;

  useEffect(() => {
    if (!scrollToDisclaimer) return;
    const el = document.getElementById('disclaimer-title');
    el?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    onDisclaimerScrolled?.();
  }, [scrollToDisclaimer, onDisclaimerScrolled]);

  const hasV5Usage = anlas?.subscription?.tier === 3 && Boolean(anlas.subscription.usage);
  const navItems: Array<{ href: string; label: string }> = [
    ...(hasV5Usage ? [{ href: '#v5-usage-section', label: 'V5 利用枠' }] : []),
    ...(onOpenDictionary ? [{ href: '#dictionary-nav-section', label: 'タグ辞書' }] : []),
    { href: '#generation-provider-section', label: '生成先' },
    { href: '#appearance-section', label: '外観' },
    { href: '#nsfw-check-section', label: '健全性チェック' },
    { href: '#howto-section', label: '使い方' },
    { href: '#token-section', label: 'トークン' },
    { href: '#backup-section', label: 'バックアップ' },
    { href: '#danger-section', label: 'Dangerゾーン' },
    { href: '#oss-license-section', label: 'ライセンス・免責' },
  ];

  return (
    <div className="settings">
      <nav className="settings-toc" aria-label="設定セクション" inert={tutorialMode || undefined}>
        <p className="settings-toc-heading">設定</p>
        <ul className="settings-toc-list">
          {navItems.map((item) => (
            <li key={item.href}>
              <a className="settings-toc-link" href={item.href}>
                {item.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="settings-content">
        <div className="settings-content" inert={tutorialMode || undefined}>
        <V5UsageCard anlas={anlas} sectionId="v5-usage-section" />
        {onOpenDictionary && (
          <section id="dictionary-nav-section" className="card settings-section" aria-labelledby="dictionary-nav-title">
            <div className="settings-nav-row">
              <div className="settings-nav-copy">
                <div className="settings-nav-title-row">
                  <h2 id="dictionary-nav-title" className="card-title">タグ辞書</h2>
                  {dictionaryCount !== undefined && (
                    <span className="lozenge tabular-nums">{dictionaryCount}件</span>
                  )}
                </div>
                <p className="hint">
                  タグの登録・編集や CSV / JSON の入出力を行います
                  {dictionaryCount !== undefined ? `（現在 ${dictionaryCount}件）` : ''}。
                </p>
              </div>
              <button type="button" className="btn btn-tonal settings-nav-btn" onClick={onOpenDictionary}>
                <BookIcon />
                <span>辞書を開く</span>
                <NextIcon />
              </button>
            </div>
          </section>
        )}
        <section id="generation-provider-section" className="card settings-section" aria-labelledby="generation-provider-title">
          <h2 id="generation-provider-title" className="card-title">生成先（プロバイダ）</h2>
          <fieldset className="theme-picker">
            <legend className="visually-hidden">生成先プロバイダ</legend>
            {PROVIDER_OPTIONS.map((option) => (
              <label key={option.value} className="theme-option">
                <span className="theme-option-head">
                  <input
                    type="radio"
                    name="generation-provider"
                    value={option.value}
                    checked={generationProvider === option.value}
                    onChange={() => onGenerationProviderChange?.(option.value)}
                  />
                  <span className="theme-option-label">{option.label}</span>
                </span>
                <span className="theme-option-hint">{option.hint}</span>
              </label>
            ))}
          </fieldset>
          <p className="hint">
            生成先を切り替えても自動では生成されません。「生成する」を押したときに選択中の生成先へ送信します。
          </p>
          {isLocal && (
            <div className="local-provider-settings">
              <div className="field">
                <label htmlFor={`${id}-sd-server-url`}>sd-server 接続先 URL</label>
                <div className="seed-row">
                  <input
                    id={`${id}-sd-server-url`}
                    type="url"
                    spellCheck={false}
                    autoCapitalize="off"
                    placeholder={DEFAULT_SD_SERVER_URL}
                    value={sdServerUrl}
                    aria-invalid={sdServerUrlError ? true : undefined}
                    onChange={(e) => onSdServerUrlChange?.(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn"
                    disabled={sdServerUrl === DEFAULT_SD_SERVER_URL}
                    onClick={() => onSdServerUrlChange?.(DEFAULT_SD_SERVER_URL)}
                  >
                    既定に戻す
                  </button>
                </div>
                {sdServerUrlError && (
                  <p className="hint local-provider-error" role="alert">
                    {sdServerUrlError}
                  </p>
                )}
              </div>
              <fieldset className="theme-picker">
                <legend className="local-model-legend">モデル種別</legend>
                {LOCAL_MODEL_OPTIONS.map((option) => (
                  <label key={option.value} className="theme-option">
                    <span className="theme-option-head">
                      <input
                        type="radio"
                        name="local-model"
                        value={option.value}
                        checked={localModel === option.value}
                        onChange={() => onLocalModelChange?.(option.value)}
                      />
                      <span className="theme-option-label">{option.label}</span>
                    </span>
                    <span className="theme-option-hint">{option.hint}</span>
                  </label>
                ))}
              </fieldset>
              <p className="hint">
                ローカル生成では NovelAI トークン・Anlas 残高取得・無料枠制限を使いません。精密参照・インペイント・キャラクター座標は利用できず、NovelAI に切り替えると再度利用できます。
              </p>
            </div>
          )}
        </section>
        <section id="appearance-section" className="card settings-section" aria-labelledby="appearance-title">
          <h2 id="appearance-title" className="card-title">外観</h2>
          <fieldset className="theme-picker">
            <legend className="visually-hidden">外観テーマ</legend>
            {THEME_OPTIONS.map((option) => (
              <label key={option.value} className="theme-option theme-option-visual">
                <span className={`theme-swatch is-${option.value}`} aria-hidden="true">
                  <span className="theme-swatch-bar" />
                  <span className="theme-swatch-body">
                    <span className="theme-swatch-pill" />
                    <span className="theme-swatch-line" />
                  </span>
                </span>
                <span className="theme-option-head">
                  <input
                    type="radio"
                    name="theme"
                    value={option.value}
                    checked={theme === option.value}
                    onChange={() => onThemeChange(option.value)}
                  />
                  <span className="theme-option-label">{option.label}</span>
                </span>
                <span className="theme-option-hint">{option.hint}</span>
              </label>
            ))}
          </fieldset>
          <p className="hint">切り替えるとすぐに画面へ反映され、自動保存されます。システム連動は OS のライト／ダーク設定に合わせます。</p>
        </section>
        <section id="nsfw-check-section" className="card settings-section" aria-labelledby="nsfw-check-title">
          <h2 id="nsfw-check-title" className="card-title">健全性チェック（NSFW 判定）</h2>
          <label className="safety-toggle">
            <input
              type="checkbox"
              checked={nsfwCheckEnabled}
              onChange={(e) => onNsfwCheckEnabledChange?.(e.target.checked)}
            />
            <span>画像の詳細画面を開いたときに自動判定する</span>
          </label>
          <fieldset className="theme-picker" disabled={!nsfwCheckEnabled}>
            <legend className="visually-hidden">判定モデル</legend>
            {NSFW_MODEL_OPTIONS.map((option) => (
              <label key={option.id} className="theme-option">
                <span className="theme-option-head">
                  <input
                    type="radio"
                    name="nsfw-model"
                    value={option.id}
                    checked={nsfwModel === option.id}
                    onChange={() => onNsfwModelChange?.(option.id)}
                  />
                  <span className="theme-option-label">{option.shortLabel}</span>
                </span>
                <span className="theme-option-hint">{option.hint}</span>
              </label>
            ))}
          </fieldset>
          <p className="hint">
            生成画像は外部サーバーへ送信されず、ブラウザ内（TensorFlow.js / nsfwjs / nsfw-detector-android）だけで判定します。初回のみ各モデルのデータを読み込みます。
          </p>
        </section>
        <section id="howto-section" className="card settings-section" aria-label="使い方">
          <h2 className="card-title">使い方</h2>
          <div className="tutorial-entry">
            <a
              href={tutorialUrl({ view: 'chapters', from: 'howto' })}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-tonal"
              onClick={
                onStartTutorial
                  ? (e) => {
                      e.preventDefault();
                      onStartTutorial({ showList: false });
                    }
                  : undefined
              }
            >
              操作チュートリアルを開く
            </a>
            <p className="hint">本番画面にガイドを重ねて、タグ編集からサンプル生成までをデータを変えずに体験できます。</p>
          </div>
          <div className="accordion-list">
            <details className="accordion">
              <summary>
                初回案内をもう一度表示
                <span className="accordion-summary">タグの例と辞書の読み込みを選び直せます</span>
              </summary>
              <div className="accordion-body">
                <p className="hint">タグの例とタグ辞書の読み込みを選び直せます。辞書と保存済みプリセットは残ります。作業中のタグをタグの例で置き換える前には確認します。</p>
                <button type="button" className="btn" disabled={firstRunDisabled} onClick={onShowFirstRun}>
                  初回案内をもう一度表示
                </button>
              </div>
            </details>
            <details className="accordion">
              <summary>
                基本的な使い方
                <span className="accordion-summary">辞書への登録から生成までの流れ</span>
              </summary>
              <div className="accordion-body">
                <ol className="howto-steps">
                  <li>辞書にタグを登録し、編集画面でタグを組み合わせてプロンプトを作ります。</li>
                  <li>ネガティブプロンプトは専用の編集タブでタグとして編集できます。</li>
                  <li>生成画面で生成設定を確認して画像を生成します。NovelAI を使う場合はこの画面の「トークン」設定が必要です（ローカル生成では不要です）。</li>
                  <li>気に入った組み合わせは、編集画面の「新しいプリセットとして保存」で名前を付けて残せます。プリセットを読み込んだ後の変更は「変更を上書き」で反映できます。</li>
                  <li>生成した画像は「PNGをダウンロード」で1枚ずつ、またはピン留めした画像を「ピン留めを ZIP 保存」でまとめて端末にダウンロードします。上限を超えると、新しく生成した画像を残し、既存の画像からピン留め以外・ダウンロード操作済み・古い順で削除されます（既存の画像がすべてピン留めのときは、ピン留め画像から同じ順で削除されます）。</li>
                </ol>
              </div>
            </details>
            <details className="accordion">
              <summary>
                自動保存の補足
                <span className="accordion-summary">作業内容は自動保存されます。生成画像は保存されません</span>
              </summary>
              <div className="accordion-body">
                <p className="hint">作業内容はこのブラウザに自動保存され、次回も続きから編集できます。</p>
                <p className="hint">生成画像は自動保存されません。必要な画像はダウンロードしてください。ピン留めもタブを閉じると消えます。</p>
                <p className="hint">辞書・プリセット・作業内容・設定を別の端末やサイトに移すときは、下の「バックアップを書き出す」を使います。</p>
              </div>
            </details>
            <details className="accordion">
              <summary>
                通信先
                <span className="accordion-summary">外部通信は選択中の生成先への送信時のみです</span>
              </summary>
              <div className="accordion-body">
                <p className="hint">アプリ本体の読み込み・更新のための配信元への通信を除き、このツールの通信先は画像生成時の NovelAI または設定したローカルの sd-server のみです。NovelAI 選択時はプロンプト・生成設定・認証用トークンをブラウザから NovelAI へ直接送信します（ローカル選択時は NovelAI トークンを送信しません）。辞書・プリセット・作業内容・設定はこのブラウザに保存し、このサイトのサーバーには送信しません。</p>
              </div>
            </details>
          </div>
        </section>
        </div>
        <TokenSettings
          key={tutorialMode ? 'tutorial' : 'live'}
          token={token}
          notify={notify}
          anlas={anlas}
          sectionId="token-section"
        />
        <div className="settings-content" inert={tutorialMode || undefined}>
        <BackupCard
          getData={getBackup}
          onImport={onImportBackup}
          notify={notify}
          importDisabled={backupImportDisabled}
          reloadCount={reloadCount}
          sectionId="backup-section"
        />
        <DangerZone onReset={onResetAll} sectionId="danger-section" />
        <section id="oss-license-section" className="card settings-section" aria-labelledby="oss-license-title">
          <h2 id="oss-license-title" className="card-title">ライセンス（オープンソースソフトウェア）</h2>
          <p className="hint">健全性チェック機能は以下のオープンソースソフトウェアを利用しています。判定結果は AI による目安であり、各 SNS の規約適合を保証するものではありません。</p>
          <ul className="license-list">
            <li><strong>infinitered/nsfwjs</strong> — MIT License (© Infinite Red, Inc.)</li>
            <li><strong>nipunru/nsfw-detector-android</strong> — MIT License (© nipunru)</li>
            <li><strong>TensorFlow.js</strong> — Apache License 2.0 (© Google LLC)</li>
          </ul>
        </section>
        <section id="disclaimer-section" className="card settings-section" aria-labelledby="disclaimer-title">
          <h2 id="disclaimer-title" className="card-title">免責事項</h2>
          <p className="hint">本ツールはNovelAIの非公式ツールであり、NovelAIの運営元による提供・承認を受けたものではありません。動作や生成結果を保証するものではなく、NovelAIの仕様変更などにより利用できなくなる場合があります。</p>
          <p className="hint">NovelAIの利用条件・料金・生成内容の取り扱いは、同サービスの規約や案内をご確認ください。利用に伴うデータの消失やその他の損害について、開発者は責任を負いかねます。ブラウザのデータ削除などで保存内容が失われる場合があるため、必要なデータはバックアップし、画像はダウンロードしてください。</p>
          <p className="hint">健全性チェック（NSFW 判定）の数値は、ブラウザ上で動作する AI モデルによる推定値・参考値であり、正確性や完全性を保証するものではありません。構図や配色などにより健全な画像でも高い数値が出たり、逆に不適切な要素を見落としたりする場合があります。各 SNS・投稿サイト・プラットフォームの規約やガイドラインへの適合を保証するものではないため、画像の公開や利用の可否はご自身の判断と責任で行ってください。判定結果の利用によって生じた損害やアカウント制限等について、開発者は責任を負いかねます。</p>
        </section>
        </div>
      </div>
    </div>
  );
}
