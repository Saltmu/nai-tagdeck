import sampleDayUrl from './assets/sample-day.webp';
import sampleSunsetHatUrl from './assets/sample-sunset-hat.webp';
import sampleSunsetStrongUrl from './assets/sample-sunset-strong.webp';
import sampleSunsetUrl from './assets/sample-sunset.webp';

export interface SampleIllustrationOptions {
  /** 夕焼け（sunset）タグが有効か */
  sunset?: boolean;
  /** 夕焼けタグの重み（1 より大きいと夕焼け表現を強調する） */
  sunsetWeight?: number;
  /** 帽子（hat）タグが有効か */
  hat?: boolean;
}

interface Props extends SampleIllustrationOptions {
  /** 選択サイズに応じた比率 */
  sizeKey?: 'portrait' | 'landscape' | 'square';
  /** 画像のアスペクト比ラベル */
  sizeLabel?: string;
  /** インペイントのマスク適用済み表現 */
  inpaintGlow?: boolean;
  /** 精密参照ラベル（表示時のみバッジを重ねる） */
  referenceBadge?: string;
  /** コンパクト表示（ギャラリーサムネイル等） */
  compact?: boolean;
}

export const SAMPLE_ILLUSTRATION_URLS = [
  sampleDayUrl,
  sampleSunsetUrl,
  sampleSunsetStrongUrl,
  sampleSunsetHatUrl,
] as const;

/** タグ状態に応じたサンプルイラスト画像（WebP）の URL を返す。 */
export function getSampleIllustrationSrc({
  sunset = true,
  sunsetWeight = 1,
  hat = false,
}: SampleIllustrationOptions = {}): string {
  if (!sunset) return sampleDayUrl;
  if (sunsetWeight > 1.01) return sampleSunsetStrongUrl;
  if (hat) return sampleSunsetHatUrl;
  return sampleSunsetUrl;
}

/** Vite が解決した同梱サンプル画像 URL から実データの WebP Blob を取得する。 */
export async function fetchSampleIllustrationBlob(url: string, signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`サンプル画像の読み込みに失敗しました (${response.status})`);
  }
  const bytes = await response.arrayBuffer();
  return new Blob([bytes], { type: 'image/webp' });
}

/** チュートリアル用の「夕暮れの街を歩く人物」生成例（アニメ調 WebP 画像）。 */
export function SampleIllustration({
  sunset = true,
  sunsetWeight = 1,
  hat = false,
  sizeKey = 'portrait',
  sizeLabel,
  inpaintGlow = false,
  referenceBadge,
  compact = false,
}: Props) {
  const strongSunset = sunset && sunsetWeight > 1.01;
  const src = getSampleIllustrationSrc({ sunset, sunsetWeight, hat });
  const alt = `夕暮れの街を歩く人物の生成例${hat ? '（帽子あり）' : '（帽子なし）'}${strongSunset ? '（夕焼け強調）' : sunset ? '（夕焼け）' : '（昼間）'}`;

  return (
    <figure className={`tutorial-illustration${compact ? ' is-compact' : ''}`}>
      <div className="tutorial-illustration-frame">
        <img
          src={src}
          alt={alt}
          className={`tutorial-illustration-img is-${sizeKey}`}
          loading="eager"
          decoding="async"
        />
        {inpaintGlow && (
          <span className="tutorial-illustration-inpaint-mask" aria-hidden="true" />
        )}
        {referenceBadge && (
          <span className="tutorial-illustration-badge">{referenceBadge}</span>
        )}
      </div>
      {!compact && (
        <figcaption className="tutorial-illustration-caption">
          <span>
            夕暮れの街を歩く人物（
            {sunset ? (strongSunset ? `夕焼け強調 ${sunsetWeight.toFixed(2)}` : '夕焼けあり') : '昼間'}
            ・{hat ? '帽子あり' : '帽子なし'}）
          </span>
          {sizeLabel && <span>{sizeLabel}</span>}
        </figcaption>
      )}
    </figure>
  );
}
