/** sd-server の既定エンドポイント（docs/sd-server-api.md 準拠）。 */
export const DEFAULT_SD_SERVER_URL = 'http://127.0.0.1:8368';

/** sd-server 側のサイズ・ステップ制限（NovelAI の無料枠制限とは独立）。 */
export const SD_SERVER_LIMITS = {
  minSide: 64,
  maxSide: 16_384,
  maxPixels: 33_554_432,
  sizeStep: 64,
  minSteps: 1,
  maxSteps: 150,
  minCfg: 0,
  maxCfg: 100,
  batchCount: 1,
} as const;

export const SD_SERVER_DEFAULT_SIZE = { width: 1024, height: 1024 } as const;

/** stable-diffusion.cpp がサポートする 21 種のサンプラー（docs/sd-server-api.md 準拠）。 */
export const SD_SERVER_SAMPLERS = [
  'euler',
  'euler_a',
  'heun',
  'dpm2',
  'dpm++2s_a',
  'dpm++2m',
  'dpm++2mv2',
  'ipndm',
  'ipndm_v',
  'lcm',
  'ddim_trailing',
  'tcd',
  'res_multistep',
  'res_2s',
  'er_sde',
  'euler_cfg_pp',
  'euler_a_cfg_pp',
  'euler_ge',
  'dpm++2m_sde',
  'dpm++2m_sde_bt',
  'lms',
] as const;

export type SdServerSampler = (typeof SD_SERVER_SAMPLERS)[number];

/** stable-diffusion.cpp がサポートする 18 種のスケジューラー（docs/sd-server-api.md 準拠）。 */
export const SD_SERVER_SCHEDULERS = [
  'discrete',
  'normal',
  'karras',
  'exponential',
  'ays',
  'gits',
  'sgm_uniform',
  'simple',
  'smoothstep',
  'kl_optimal',
  'lcm',
  'bong_tangent',
  'ltx2',
  'logit_normal',
  'flux2',
  'flux',
  'beta',
  'llada_image',
] as const;

export type SdServerScheduler = (typeof SD_SERVER_SCHEDULERS)[number];

export const NOVELAI_TO_SD_SERVER_SAMPLER: Readonly<Record<string, SdServerSampler>> = {
  k_euler_ancestral: 'euler_a',
  k_euler: 'euler',
  k_dpmpp_2s_ancestral: 'dpm++2s_a',
  k_dpmpp_2m_sde: 'dpm++2m_sde',
  k_dpmpp_2m: 'dpm++2m',
  k_dpmpp_sde: 'dpm++2m_sde',
};

export const SD_SERVER_TO_APP_SAMPLER: Readonly<Partial<Record<SdServerSampler, string>>> = {
  euler_a: 'k_euler_ancestral',
  euler: 'k_euler',
  'dpm++2s_a': 'k_dpmpp_2s_ancestral',
  'dpm++2m_sde': 'k_dpmpp_2m_sde',
  'dpm++2m': 'k_dpmpp_2m',
};

export const NOVELAI_TO_SD_SERVER_SCHEDULER: Readonly<Record<string, SdServerScheduler>> = {
  karras: 'karras',
  exponential: 'exponential',
  polyexponential: 'karras',
};
