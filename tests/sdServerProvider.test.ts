import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_GENERATION, SEED_MAX } from '../src/lib/generation';
import { localPromptToNovelAI } from '../src/lib/localPrompt';
import { parseTagList } from '../src/lib/prompt';
import { promptImportFromGeneratedImage } from '../src/lib/promptImport';
import {
  buildSdServerImgGenRequest,
  describeSdServerError,
  extractSdServerImages,
  mapSamplerToSdServer,
  mapSchedulerToSdServer,
  parseSeedFromGenerationInfo,
  resolveSdServerSize,
  SdServerError,
} from '../src/lib/sdServer';
import { createSdServerGenerationProvider } from '../src/lib/sdServerProvider';

// 最小の有効な PNG ヘッダ（sniffImageType が image/png と判定する 8 バイト）
const VALID_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const VALID_PNG_B64 = btoa(String.fromCharCode(...VALID_PNG_BYTES));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('sdServer パラメータ変換', () => {
  it('NovelAI の無料枠サイズ制限を適用せず sd-server 向けの寸法を解決する', () => {
    // 1536×1536 = 2,359,296 px（NovelAI 無料枠 1,048,576 px を大きく超える）
    expect(resolveSdServerSize({ size: 'custom', customWidth: 1536, customHeight: 1536 })).toEqual({
      width: 1536,
      height: 1536,
    });
    expect(resolveSdServerSize({ size: 'custom', customWidth: 2048, customHeight: 1536 })).toEqual({
      width: 2048,
      height: 1536,
    });
    // プリセットはそのまま解決
    expect(resolveSdServerSize({ size: 'square' })).toEqual({ width: 1024, height: 1024 });
    // 64 の倍数丸め・sd-server 上限クランプ
    expect(resolveSdServerSize({ size: 'custom', customWidth: 1000, customHeight: 500 })).toEqual({
      width: 1024,
      height: 512,
    });
  });

  it('サンプラーとノイズスケジュールを検証済み sd-server 仕様へ変換する', () => {
    expect(mapSamplerToSdServer('k_euler_ancestral')).toBe('euler_a');
    expect(mapSamplerToSdServer('k_euler')).toBe('euler');
    expect(mapSamplerToSdServer('k_dpmpp_2s_ancestral')).toBe('dpm++2s_a');
    expect(mapSamplerToSdServer('k_dpmpp_2m_sde')).toBe('dpm++2m_sde');
    expect(mapSamplerToSdServer('k_dpmpp_2m')).toBe('dpm++2m');
    expect(mapSamplerToSdServer('k_dpmpp_sde')).toBe('dpm++2m_sde');
    expect(mapSamplerToSdServer('res_multistep')).toBe('res_multistep');
    expect(mapSamplerToSdServer('unknown_sampler', 'sdxl')).toBe('euler_a');
    expect(mapSamplerToSdServer('unknown_sampler', 'anima')).toBe('euler');

    expect(mapSchedulerToSdServer('karras')).toBe('karras');
    expect(mapSchedulerToSdServer('exponential')).toBe('exponential');
    expect(mapSchedulerToSdServer('polyexponential')).toBe('karras');
    expect(mapSchedulerToSdServer('discrete')).toBe('discrete');
    expect(mapSchedulerToSdServer('unknown_scheduler')).toBe('karras');
  });

  it('batch_count=1・32-bit 明示シード・sample_params を含むリクエスト本文を組み立てる', () => {
    const req = buildSdServerImgGenRequest({
      prompt: '1girl, (blue eyes:1.2)',
      negativePrompt: 'lowres',
      settings: {
        ...DEFAULT_GENERATION,
        mode: 'furry',
        size: 'custom',
        customWidth: 1536,
        customHeight: 1536,
        steps: 35,
        scale: 6.5,
        sampler: 'k_dpmpp_2m_sde',
        noiseSchedule: 'polyexponential',
        seed: 123456789,
      },
      model: 'sdxl',
    });

    expect(req).toEqual({
      prompt: '1girl, (blue eyes:1.2)',
      negative_prompt: 'lowres',
      width: 1536,
      height: 1536,
      seed: 123456789,
      batch_count: 1,
      embed_image_metadata: true,
      output_format: 'png',
      sample_params: {
        sample_method: 'dpm++2m_sde',
        scheduler: 'karras',
        sample_steps: 35,
        guidance: {
          txt_cfg: 6.5,
        },
      },
    });
  });

  it('generation_info の DGL 形式から 32-bit 範囲内の seed を抽出し、64-bit 超過や欠落は undefined にする', () => {
    expect(
      parseSeedFromGenerationInfo('# version: 0.0.0\n\nvar {\n    cfg_scale = 5.0\n    seed = 123456789\n}\n'),
    ).toBe(123456789);
    expect(parseSeedFromGenerationInfo(`var {\n  seed = ${SEED_MAX}\n}`)).toBe(SEED_MAX);
    expect(parseSeedFromGenerationInfo('var {\n  seed = 8988825887882859404\n}')).toBeUndefined();
    expect(parseSeedFromGenerationInfo('no seed here')).toBeUndefined();
    expect(parseSeedFromGenerationInfo(undefined)).toBeUndefined();
  });
});

describe('createSdServerGenerationProvider', () => {
  it('正常応答（queued → generating → completed）で ImageResult とメタデータを返し、NovelAI トークンを送信しない', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            id: 'job_abc_0001',
            kind: 'img_gen',
            poll_url: '/sdcpp/v1/jobs/job_abc_0001',
            status: 'queued',
          },
          202,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          id: 'job_abc_0001',
          status: 'generating',
          progress: { stage: 'executing', completed: 10, total: 20 },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          id: 'job_abc_0001',
          status: 'completed',
          result: {
            output_format: 'png',
            images: [
              {
                index: 0,
                b64_json: VALID_PNG_B64,
                generation_info: 'var {\n  seed = 987654321\n}\n',
              },
            ],
          },
          error: null,
        }),
      );

    const provider = createSdServerGenerationProvider({
      baseUrl: 'http://127.0.0.1:8368/',
      model: 'sdxl',
      pollIntervalMs: 0,
      fetchImpl: fetchMock,
      randomSeedFn: () => 555555,
    });

    const out = await provider.generate(
      {
        token: 'pst-secret-novelai-token',
        prompt: '1girl, (blue eyes:1.2)',
        negative: 'lowres',
        characters: [{ prompt: 'red scarf', negative: 'blurry', center: { x: 0.25, y: 0.75 } }],
        settings: {
          ...DEFAULT_GENERATION,
          mode: 'furry',
          size: 'custom',
          customWidth: 1536,
          customHeight: 1024,
          steps: 32,
          scale: 5.5,
          sampler: 'k_euler_ancestral',
          noiseSchedule: 'karras',
          seed: null,
        },
      },
      new AbortController().signal,
    );

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const [submitUrl, submitInit] = fetchMock.mock.calls[0]!;
    expect(submitUrl).toBe('http://127.0.0.1:8368/sdcpp/v1/img_gen');
    expect(submitInit?.method).toBe('POST');
    expect(submitInit?.credentials).toBe('omit');

    // どのリクエストにも NovelAI トークンや Authorization / X-Api-Key が含まれないこと
    for (const [url, init] of fetchMock.mock.calls) {
      expect(String(url)).not.toContain('pst-secret-novelai-token');
      const headers = new Headers(init?.headers);
      expect(headers.get('authorization')).toBeNull();
      expect(headers.get('x-api-key')).toBeNull();
      if (typeof init?.body === 'string') {
        expect(init.body).not.toContain('pst-secret-novelai-token');
      }
    }

    const sentBody = JSON.parse(String(submitInit?.body));
    expect(sentBody).toMatchObject({
      prompt: '1girl, (blue eyes:1.2), red scarf',
      negative_prompt: 'lowres, blurry',
      width: 1536,
      height: 1024,
      seed: 555555,
      batch_count: 1,
      sample_params: {
        sample_method: 'euler_a',
        scheduler: 'karras',
        sample_steps: 32,
        guidance: { txt_cfg: 5.5 },
      },
    });
    expect(sentBody.prompt).not.toContain('fur dataset');

    expect(fetchMock.mock.calls[1]![0]).toBe('http://127.0.0.1:8368/sdcpp/v1/jobs/job_abc_0001');
    expect(fetchMock.mock.calls[2]![0]).toBe('http://127.0.0.1:8368/sdcpp/v1/jobs/job_abc_0001');

    expect(out.images).toHaveLength(1);
    expect(out.images[0]!.blob.type).toBe('image/png');
    expect(out.images[0]!.blob.size).toBe(VALID_PNG_BYTES.length);
    expect(out.images[0]!.seed).toBe(987654321);
    expect(out.metadata).toEqual({
      seed: 555555,
      width: 1536,
      height: 1024,
      prompt: '1girl, 1.2::blue eyes::, red scarf',
      negativePrompt: 'lowres, blurry',
      characterDetails: [],
      params: {
        mode: 'furry',
        steps: 32,
        scale: 5.5,
        sampler: 'k_euler_ancestral',
        noiseSchedule: 'karras',
        cfgRescale: 0,
        dynamicThresholding: false,
      },
    });
    // 履歴取り込み時にサンプラー・重みが欠落せず復元できることも確認
    const imported = promptImportFromGeneratedImage(
      {
        id: 'img-1',
        url: 'blob:img-1',
        blob: out.images[0]!.blob,
        seed: out.images[0]!.seed ?? out.metadata.seed,
        width: out.metadata.width,
        height: out.metadata.height,
        prompt: out.metadata.prompt,
        characterPrompts: [],
        negativePrompt: out.metadata.negativePrompt,
        characterDetails: out.metadata.characterDetails,
        params: out.metadata.params,
        createdAt: Date.now(),
        downloaded: false,
        pinned: false,
      },
      [],
    );
    expect(imported.generation.values.sampler).toBe('k_euler_ancestral');
    expect(imported.generation.values.noiseSchedule).toBe('karras');
    expect(imported.characters).toHaveLength(0);
  });

  it('応答に seed が含まれない場合でも ImageResult.seed=undefined として返し、metadata.seed を保持する', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        id: 'job_no_seed',
        status: 'completed',
        result: {
          output_format: 'png',
          images: [{ index: 0, b64_json: VALID_PNG_B64 }],
        },
      }),
    );

    const provider = createSdServerGenerationProvider({
      pollIntervalMs: 0,
      fetchImpl: fetchMock,
    });

    const out = await provider.generate(
      {
        prompt: '1girl',
        negative: '',
        characters: [],
        settings: { ...DEFAULT_GENERATION, seed: 42 },
      },
      new AbortController().signal,
    );

    expect(out.images).toHaveLength(1);
    expect(out.images[0]!.seed).toBeUndefined();
    expect(out.metadata.seed).toBe(42);
  });

  it('接続失敗（TypeError）を適切にエラー伝播し、案内文を返す', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const provider = createSdServerGenerationProvider({
      pollIntervalMs: 0,
      fetchImpl: fetchMock,
    });

    let caught: unknown;
    try {
      await provider.generate(
        {
          prompt: '1girl',
          negative: '',
          characters: [],
          settings: DEFAULT_GENERATION,
        },
        new AbortController().signal,
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(TypeError);
    expect(provider.describeError(caught)).toContain('接続できませんでした');
    expect(provider.describeError(caught)).toContain('CORS');
  });

  it('HTTP エラー（400 / 401 / 403 / 429 / 503）とジョブ失敗（failed）を SdServerError に変換する', async () => {
    const cases: Array<{ status: number; body: unknown; expectedSubstr: string }> = [
      { status: 400, body: { error: 'invalid generation parameters' }, expectedSubstr: '受け付けられませんでした' },
      {
        status: 401,
        body: { error: { code: 401, message: 'Invalid API Key', type: 'authentication_error' } },
        expectedSubstr: '認証に失敗しました',
      },
      { status: 403, body: { error: 'Request origin is not allowed' }, expectedSubstr: '--cors-origins' },
      { status: 429, body: { error: 'job queue is full' }, expectedSubstr: 'ジョブキューがいっぱい' },
      {
        status: 503,
        body: { error: 'No current model is configured', code: 'model_not_loaded' },
        expectedSubstr: 'モデルが読み込まれていない',
      },
    ];

    for (const c of cases) {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse(c.body, c.status));
      const provider = createSdServerGenerationProvider({ pollIntervalMs: 0, fetchImpl: fetchMock });

      let caught: unknown;
      try {
        await provider.generate(
          { prompt: '1girl', negative: '', characters: [], settings: DEFAULT_GENERATION },
          new AbortController().signal,
        );
      } catch (e) {
        caught = e;
      }

      expect(caught).toBeInstanceOf(SdServerError);
      expect((caught as SdServerError).status).toBe(c.status);
      expect(provider.describeError(caught)).toContain(c.expectedSubstr);
    }

    // ジョブ status: "failed"
    const failedFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ id: 'job_fail', status: 'queued' }, 202))
      .mockResolvedValueOnce(
        jsonResponse({
          id: 'job_fail',
          status: 'failed',
          error: { code: 'generation_failed', message: 'generate_image returned empty results' },
        }),
      );
    const failedProvider = createSdServerGenerationProvider({ pollIntervalMs: 0, fetchImpl: failedFetch });
    await expect(
      failedProvider.generate(
        { prompt: '1girl', negative: '', characters: [], settings: DEFAULT_GENERATION },
        new AbortController().signal,
      ),
    ).rejects.toThrow('generate_image returned empty results');
  });

  it('不正な画像応答（空配列・base64 不正・非画像バイナリ）を拒否する', () => {
    expect(() => extractSdServerImages({ images: [] })).toThrow('応答に画像が含まれていませんでした');
    expect(() => extractSdServerImages({ images: [{ b64_json: '!!!not-base64!!!' }] })).toThrow(
      '応答の画像データを読み取れませんでした',
    );
    expect(() => extractSdServerImages({ images: [{ b64_json: btoa('plain text, not png') }] })).toThrow(
      '応答の画像データが不正です',
    );
  });

  it('中断時はポーリングを停止し、sd-server へキャンセル通知を送って AbortError を投げる', async () => {
    const controller = new AbortController();

    // すでに中断済みならリクエストを一切送らない
    const neverFetch = vi.fn<typeof fetch>();
    const preAborted = new AbortController();
    preAborted.abort();
    const preProvider = createSdServerGenerationProvider({ pollIntervalMs: 0, fetchImpl: neverFetch });
    await expect(
      preProvider.generate(
        { prompt: '1girl', negative: '', characters: [], settings: DEFAULT_GENERATION },
        preAborted.signal,
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(neverFetch).not.toHaveBeenCalled();

    // ポーリング待機中に中断すると cancel エンドポイントへ通知する
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const urlStr = String(url);
      if (urlStr.endsWith('/sdcpp/v1/img_gen')) {
        // ジョブ投入直後にユーザー中断を発火
        queueMicrotask(() => controller.abort());
        return jsonResponse({ id: 'job_cancel_1', status: 'queued' }, 202);
      }
      if (urlStr.endsWith('/sdcpp/v1/jobs/job_cancel_1/cancel')) {
        expect(init?.method).toBe('POST');
        return jsonResponse({ id: 'job_cancel_1', cancel_requested: true }, 200);
      }
      throw new Error(`unexpected fetch: ${urlStr}`);
    });

    const provider = createSdServerGenerationProvider({
      pollIntervalMs: 50,
      fetchImpl: fetchMock,
    });

    await expect(
      provider.generate(
        { prompt: '1girl', negative: '', characters: [], settings: DEFAULT_GENERATION },
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:8368/sdcpp/v1/jobs/job_cancel_1/cancel',
      expect.objectContaining({ method: 'POST', credentials: 'omit' }),
    );
  });

  it('タイムアウトエラーに対して分かりやすい文言を返す', () => {
    expect(describeSdServerError(new DOMException('timeout', 'TimeoutError'))).toContain('タイムアウト');
  });

  it('履歴メタデータのプロンプトは重みとエスケープ括弧を保った NovelAI 取り込み互換形式で記録する', () => {
    const restored = localPromptToNovelAI('1girl, (blue eyes:1.2), (miku \\(vocaloid\\):1.15), shadow \\(dark\\)');
    expect(restored).toBe('1girl, 1.2::blue eyes::, 1.15::miku (vocaloid)::, shadow (dark)');
    expect(parseTagList(restored)).toEqual([
      { tag: '1girl', weight: 1 },
      { tag: 'blue eyes', weight: 1.2 },
      { tag: 'miku (vocaloid)', weight: 1.15 },
      { tag: 'shadow (dark)', weight: 1 },
    ]);
  });

  it('実 fetch 同様に signal 中断で body 読み取りが失敗する応答でも、投入受付後のジョブ ID を回収して cancel を送る', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const urlStr = String(url);
      if (urlStr.endsWith('/sdcpp/v1/img_gen')) {
        const fetchSignal = init?.signal;
        // 応答ヘッダ到達直後にユーザー中断が起き、その後に body (.json()) が到着するケースを再現
        queueMicrotask(() => controller.abort());
        return {
          ok: true,
          status: 202,
          headers: new Headers({ 'Content-Type': 'application/json' }),
          async json() {
            await Promise.resolve();
            if (fetchSignal?.aborted) {
              throw new DOMException('Body stream aborted', 'AbortError');
            }
            return { id: 'job_body_race', status: 'queued' };
          },
        } as unknown as Response;
      }
      if (urlStr.endsWith('/sdcpp/v1/jobs/job_body_race/cancel')) {
        return jsonResponse({ id: 'job_body_race', cancel_requested: true }, 200);
      }
      throw new Error(`unexpected fetch: ${urlStr}`);
    });

    const provider = createSdServerGenerationProvider({
      pollIntervalMs: 50,
      fetchImpl: fetchMock,
    });

    await expect(
      provider.generate(
        { prompt: '1girl', negative: '', characters: [], settings: DEFAULT_GENERATION },
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });

    // バックグラウンド回収マイクロタスクの完了を待つ
    await new Promise((r) => setTimeout(r, 10));

    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:8368/sdcpp/v1/jobs/job_body_race/cancel',
      expect.objectContaining({ method: 'POST', credentials: 'omit' }),
    );
  });
});
