import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { build as viteBuild, type Plugin } from 'vite';
import { describe, expect, it, vi } from 'vitest';
import viteConfig, {
  buildSwAsset,
  createSdServerProxy,
  CSP_HEADER,
  CSP_META,
  isLoopbackAddress,
  isPrecacheExcludedChunk,
  type SwBuildInput,
} from '../vite.config';

const template = readFileSync(resolve('src/sw-template.js'), 'utf-8');
const PAGE_HTML = '<!doctype html><script src="./assets/index-aaaa1111.js"></script><title>v1</title>';

function baseInput(): SwBuildInput {
  return {
    bundle: {
      'index.html': { type: 'asset', source: PAGE_HTML },
      'assets/index-aaaa1111.js': { type: 'chunk', code: 'console.log(1);' },
      'assets/index-bbbb2222.css': { type: 'asset', source: 'body{color:#000}' },
    },
    publicFiles: {
      'manifest.webmanifest': '{"name":"nai-tagdeck"}',
      'icons/favicon-32.png': new Uint8Array([1, 2, 3, 4]),
      'icons/apple-touch-icon.png': new Uint8Array([5, 6, 7, 8]),
      'icons/icon-192.png': new Uint8Array([9, 10, 11, 12]),
      'icons/icon-512.png': new Uint8Array([13, 14, 15, 16]),
      'brand/icon.svg': '<svg/>',
      'theme-init.js': 'localStorage.getItem("nai-tagdeck:theme");',
      'sitemap.xml': '<urlset/>',
      'robots.txt': 'User-agent: *',
    },
    template,
  };
}

describe('buildSwAsset', () => {
  it('excludes sitemap.xml and robots.txt from precache and keeps relative ./ paths', () => {
    const { precache } = buildSwAsset(baseInput());
    expect(precache).toEqual([
      './assets/index-aaaa1111.js',
      './assets/index-bbbb2222.css',
      './brand/icon.svg',
      './icons/apple-touch-icon.png',
      './icons/favicon-32.png',
      './icons/icon-192.png',
      './icons/icon-512.png',
      './manifest.webmanifest',
      './theme-init.js',
    ]);
    expect(precache.some((entry) => entry.includes('sitemap.xml') || entry.includes('robots.txt'))).toBe(false);
    expect(precache.some((entry) => entry.includes('index.html'))).toBe(false);
  });

  it('produces the same version regardless of object key order', () => {
    const a = buildSwAsset(baseInput());
    const b = buildSwAsset({
      bundle: {
        'assets/index-bbbb2222.css': { type: 'asset', source: 'body{color:#000}' },
        'assets/index-aaaa1111.js': { type: 'chunk', code: 'console.log(1);' },
        'index.html': { type: 'asset', source: PAGE_HTML },
      },
      publicFiles: {
        'sitemap.xml': '<urlset/>',
        'manifest.webmanifest': '{"name":"nai-tagdeck"}',
        'theme-init.js': 'localStorage.getItem("nai-tagdeck:theme");',
        'brand/icon.svg': '<svg/>',
        'icons/icon-512.png': new Uint8Array([13, 14, 15, 16]),
        'icons/icon-192.png': new Uint8Array([9, 10, 11, 12]),
        'icons/apple-touch-icon.png': new Uint8Array([5, 6, 7, 8]),
        'icons/favicon-32.png': new Uint8Array([1, 2, 3, 4]),
        'robots.txt': 'User-agent: *',
      },
      template,
    });
    expect(a.version).toBe(b.version);
    expect(a.precache).toEqual(b.precache);
  });

  it('embeds offline html without expanding replacement tokens', () => {
    const input = baseInput();
    input.bundle['index.html'] = { type: 'asset', source: '<title>$&</title>' };
    const { source } = buildSwAsset(input);
    expect(source).toContain(JSON.stringify('<title>$&</title>'));
    expect(source).not.toContain('__OFFLINE_HTML__');
  });

  it('updates version when index.html, bundle assets, public files, or sw-template change without renaming', () => {
    const base = buildSwAsset(baseInput());

    const htmlChanged = baseInput();
    htmlChanged.bundle['index.html'] = { type: 'asset', source: '<!doctype html><title>v2</title>' };
    expect(buildSwAsset(htmlChanged).version).not.toBe(base.version);

    const chunkChanged = baseInput();
    chunkChanged.bundle['assets/index-aaaa1111.js'] = { type: 'chunk', code: 'console.log(2);' };
    expect(buildSwAsset(chunkChanged).version).not.toBe(base.version);

    const manifestChanged = baseInput();
    manifestChanged.publicFiles['manifest.webmanifest'] = '{"name":"nai-tagdeck-v2"}';
    expect(buildSwAsset(manifestChanged).version).not.toBe(base.version);

    const iconChanged = baseInput();
    iconChanged.publicFiles['icons/favicon-32.png'] = new Uint8Array([1, 2, 3, 99]);
    expect(buildSwAsset(iconChanged).version).not.toBe(base.version);

    const templateChanged = baseInput();
    templateChanged.template = `${template}\n// updated`;
    expect(buildSwAsset(templateChanged).version).not.toBe(base.version);

    const sitemapChanged = baseInput();
    sitemapChanged.publicFiles['sitemap.xml'] = '<urlset><url/></urlset>';
    expect(buildSwAsset(sitemapChanged).version).toBe(base.version);
  });

  it('does not keep development brand-concepts under public/', () => {
    expect(existsSync(resolve('public/brand-concepts'))).toBe(false);
    expect(existsSync(resolve('docs/brand-concepts/index.html'))).toBe(true);
  });
});

function readJsonValue(source: string, marker: string): unknown {
  const start = source.indexOf(marker);
  if (start < 0) throw new Error(marker);
  const slice = source.slice(start + marker.length);
  if (slice.startsWith('"')) {
    let escaped = false;
    for (let i = 1; i < slice.length; i++) {
      const ch = slice[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') return JSON.parse(slice.slice(0, i + 1));
    }
  }
  throw new Error(`unterminated ${marker}`);
}

function extractBuildOutputs(result: Awaited<ReturnType<typeof viteBuild>>) {
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => ('output' in r ? r.output : []));
  const byName = new Map(outputs.map((item) => [item.fileName, item]));
  const htmlAsset = byName.get('index.html');
  const swAsset = byName.get('sw.js');
  if (htmlAsset?.type !== 'asset' || typeof htmlAsset.source !== 'string') {
    throw new Error('missing index.html asset in build output');
  }
  if (swAsset?.type !== 'asset' || typeof swAsset.source !== 'string') {
    throw new Error('missing sw.js asset in build output');
  }
  const cacheMatch = swAsset.source.match(/const CACHE = '([^']+)';/);
  const precacheMatch = swAsset.source.match(/const PRECACHE = (\[.*?\]);/);
  if (!cacheMatch?.[1] || !precacheMatch?.[1]) {
    throw new Error('failed to parse CACHE or PRECACHE from sw.js');
  }
  return {
    html: htmlAsset.source,
    offlineHtml: readJsonValue(swAsset.source, 'const OFFLINE_HTML = ') as string,
    cacheName: cacheMatch[1],
    precache: JSON.parse(precacheMatch[1]) as string[],
    chunkNames: outputs.filter((o) => o.type === 'chunk').map((o) => o.fileName).sort(),
    chunkCode: new Map(
      outputs.filter((o) => o.type === 'chunk').map((o) => [o.fileName, o.code]),
    ),
  };
}

describe('Vite build swPlugin integration', () => {
  // 本番ビルドを 2 回実行するため、単体でも約 2.8 秒かかる。並列実行時の負荷で
  // 既定の 5 秒タイムアウトを超えて間欠的に失敗していた（#140）ため、
  // 作業に見合うタイムアウトをテスト単位で指定する。
  it('updates SW cache name when only index.html changes in a real Vite build', { timeout: 30_000 }, async () => {
    const first = extractBuildOutputs(
      await viteBuild({
        configFile: resolve('vite.config.ts'),
        logLevel: 'silent',
        build: { write: false },
      }),
    );

    const mutateTitlePlugin: Plugin = {
      name: 'test-mutate-html-title',
      enforce: 'pre',
      transformIndexHtml(html) {
        return html.replace(/<title>.*?<\/title>/, '<title>nai-tagdeck updated title</title>');
      },
    };

    const second = extractBuildOutputs(
      await viteBuild({
        configFile: resolve('vite.config.ts'),
        logLevel: 'silent',
        plugins: [mutateTitlePlugin],
        build: { write: false },
      }),
    );

    expect(second.html).not.toBe(first.html);
    expect(second.chunkNames).toEqual(first.chunkNames);
    expect(second.precache).toEqual(first.precache);
    expect(second.cacheName).not.toBe(first.cacheName);
    expect(first.precache).not.toContain('./index.html');
    expect(first.precache).not.toContain('./');
    expect(first.precache).not.toContain('./sitemap.xml');
    expect(first.precache.some((entry) => entry.startsWith('./models/'))).toBe(false);
    expect(first.offlineHtml).toBe(first.html);
    const deployBase = 'https://shishio.x0.to/nai-tagdeck/';
    const refs = [...first.offlineHtml.matchAll(/\b(?:src|href)="(\.\/[^"]+)"/g)].map((match) => match[1] ?? '');
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) {
      const url = new URL(ref, deployBase);
      expect(url.href.startsWith(deployBase)).toBe(true);
      expect(first.precache).toContain(`.${url.pathname.slice(new URL(deployBase).pathname.length - 1)}`);
    }
    expect(first.html).toContain(`content="${CSP_META}"`);
    expect(first.html).not.toContain('frame-ancestors');
    expect(first.html).not.toContain('data:');
  });

  it('splits lazy screens and data out of the initial entry chunk and precaches every chunk', async () => {
    const built = extractBuildOutputs(
      await viteBuild({
        configFile: resolve('vite.config.ts'),
        logLevel: 'silent',
        build: { write: false },
      }),
    );
    const entrySrc = built.html.match(/<script[^>]*src="(\.\/assets\/[^"]+\.js)"/)?.[1];
    if (!entrySrc) throw new Error('missing entry script in index.html');
    const entryName = entrySrc.slice(2);
    const entryCode = built.chunkCode.get(entryName);
    if (entryCode === undefined) throw new Error(`missing entry chunk ${entryName}`);
    // 分離先チャンクごとの目印（初期チャンクの Editor の QUALITY_PICKS にある
    // 'very aesthetic' とは違い、辞書データの読み仮名など固有の文字列を使う）。
    const splitChunks: Array<[prefix: string, marker: string]> = [
      ['sampleDictionary-', '美的 びてき'],
      ['sampleWorkspace-', 'サンプルキャラ'],
      ['DictionaryView-', '初期タグを読み込む'],
      ['SettingsView-', 'バックアップを読み込む'],
      ['PromptImportDialog-', 'PNG の生成情報を読み込んでいます'],
      ['ImageViewer-', '画像の拡大表示'],
      ['InpaintDialog-', 'マスク描画キャンバス'],
      ['imageZip-', 'application/zip'],
    ];
    for (const [prefix, marker] of splitChunks) {
      const name = built.chunkNames.find((n) => n.split('/').at(-1)?.startsWith(prefix));
      expect(name, `${prefix} chunk`).toBeDefined();
      expect(built.chunkCode.get(name!) ?? '').toContain(marker);
      expect(entryCode).not.toContain(marker);
    }
    const excludedModelChunks = built.chunkNames.filter((name) => isPrecacheExcludedChunk(name));
    expect(excludedModelChunks.length).toBeGreaterThan(0);
    for (const name of built.chunkNames) {
      if (isPrecacheExcludedChunk(name)) {
        expect(built.precache).not.toContain(`./${name}`);
      } else {
        expect(built.precache).toContain(`./${name}`);
      }
    }
  });
});

describe('security headers', () => {
  it('limits connect-src to NovelAI and loopback sd-server endpoints', () => {
    expect(CSP_META).toContain(
      "connect-src 'self' https://image.novelai.net http://127.0.0.1:* http://localhost:* https://127.0.0.1:* https://localhost:*",
    );
    const connectSrc = CSP_META.split('; ')
      .find((directive) => directive.startsWith('connect-src '))
      ?.split(' ')
      .slice(1);
    expect(connectSrc).toEqual([
      "'self'",
      'https://image.novelai.net',
      'http://127.0.0.1:*',
      'http://localhost:*',
      'https://127.0.0.1:*',
      'https://localhost:*',
    ]);
    expect(createSdServerProxy(false)).toBeUndefined();
    expect(viteConfig.preview?.proxy).toEqual({});

    const proxy = createSdServerProxy(true);
    expect(proxy).toMatchObject({
      '/sdcpp': {
        target: 'http://127.0.0.1:8368',
        changeOrigin: false,
      },
    });
    expect(isLoopbackAddress('127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('::1')).toBe(true);
    expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('192.168.1.10')).toBe(false);
    expect(isLoopbackAddress(undefined)).toBe(false);

    const bypass = proxy!['/sdcpp']!.bypass!;
    expect(
      bypass(
        { url: '/sdcpp/v1/capabilities', socket: { remoteAddress: '127.0.0.1' } } as never,
        undefined,
        proxy!['/sdcpp']!,
      ),
    ).toBeUndefined();
    const res = { statusCode: 200, end: vi.fn(), writableEnded: false };
    expect(
      bypass(
        { url: '/sdcpp/v1/img_gen', socket: { remoteAddress: '192.168.1.10' } } as never,
        res as never,
        proxy!['/sdcpp']!,
      ),
    ).toBe('/sdcpp/v1/img_gen');
    expect(res.statusCode).toBe(403);
    expect(res.end).toHaveBeenCalledTimes(1);
    expect(
      bypass(
        { url: '/sdcpp/v1/img_gen', socket: { remoteAddress: '192.168.1.10' } } as never,
        undefined,
        proxy!['/sdcpp']!,
      ),
    ).toBe(false);
  });

  it('keeps data: out of img-src and sends frame-ancestors only on the HTTP header', () => {
    expect(CSP_META).toContain("img-src 'self' blob:");
    expect(CSP_META).not.toContain('data:');
    expect(CSP_META).not.toContain('frame-ancestors');
    const htaccess = readFileSync(resolve('deploy/htaccess.example'), 'utf8');
    expect(htaccess).toContain(`Content-Security-Policy "${CSP_HEADER}"`);
    expect(CSP_HEADER.endsWith("frame-ancestors 'none'")).toBe(true);
    const workflow = readFileSync(resolve('.github/workflows/deploy.yml'), 'utf8');
    const mirrors = workflow.split('\n').filter((line) => line.includes('mirror '));
    const assetMirrors = mirrors.filter((line) => line.includes('dist/assets'));
    const pageMirrors = mirrors.filter((line) => line.includes(' dist .'));
    expect(pageMirrors.some((line) => line.includes('--exclude-glob .htaccess --exclude-glob robots.txt'))).toBe(true);
    expect(pageMirrors.every((line) => line.includes('--transfer-all'))).toBe(true);
    expect(assetMirrors.some((line) => line.includes('--transfer-all') || line.includes('--delete-excluded') || line.includes('--delete-first'))).toBe(false);
    expect(workflow).toContain('cmp -s dist/index.html');
    expect(workflow).toContain('cmp -s dist/sw.js');
  });
});

describe('theme-init.js のプリキャッシュと CSP 準拠', () => {
  it('theme-init.js をプリキャッシュし、両ページからインラインなしで読み込む', () => {
    expect(existsSync(resolve('public/theme-init.js'))).toBe(true);
    const { precache } = buildSwAsset(baseInput());
    expect(precache).toContain('./theme-init.js');
    expect(CSP_META).toContain("script-src 'self'");
    for (const [file, src] of [
      ['index.html', './theme-init.js'],
      ['tutorial/index.html', '../theme-init.js'],
    ] as const) {
      const html = readFileSync(resolve(file), 'utf-8');
      expect(html).toContain(`<script src="${src}"></script>`);
      // インラインスクリプトは CSP（script-src 'self'）違反になるため置けない。
      expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    }
  });
});

interface MockRequest {
  url: string;
  method: string;
  mode: string;
}

interface SwBackend {
  store: Map<string, Map<string, Response>>;
  indexedDB: { open(name: string, version: number): unknown };
}

function createSwBackend(): SwBackend {
  const store = new Map<string, Map<string, Response>>();
  let order: string[] = [];
  let tail = Promise.resolve();
  const indexedDB = {
    open(_name: string, _version: number) {
      const pendingGets: Array<{ result: string[]; onsuccess: (() => void) | null }> = [];
      let oncomplete: (() => void) | null = null;
      let onsuccess: (() => void) | null = null;
      let onupgradeneeded: (() => void) | null = null;
      const db = {
        objectStoreNames: { contains: () => true },
        close() {},
        transaction() {
          return {
            objectStore() {
              return {
                get() {
                  const got = { result: order.slice(), onsuccess: null as (() => void) | null };
                  pendingGets.push(got);
                  return got;
                },
                put(value: string[]) {
                  order = value.slice();
                },
              };
            },
            set oncomplete(fn: () => void) {
              oncomplete = fn;
            },
            set onerror(_fn: () => void) {},
            set onabort(_fn: () => void) {},
          };
        },
      };
      const request = {
        result: db,
        error: null,
        set onsuccess(fn: () => void) {
          onsuccess = fn;
        },
        set onerror(_fn: () => void) {},
        set onupgradeneeded(fn: () => void) {
          onupgradeneeded = fn;
        },
      };
      tail = tail.then(
        () =>
          new Promise<void>((resolve) => {
            queueMicrotask(() => {
              onupgradeneeded?.();
              onsuccess?.();
              queueMicrotask(() => {
                for (const got of pendingGets) got.onsuccess?.();
                oncomplete?.();
                resolve();
              });
            });
          }),
      );
      return request;
    },
  };
  return { store, indexedDB };
}

function createSwHarness(
  swSource: string,
  baseUrl: string,
  options?: {
    failPuts?: boolean;
    backend?: SwBackend;
    onAddAll?: () => Promise<void> | void;
    duringKeys?: () => Promise<void> | void;
  },
) {
  const listeners = new Map<string, (event: unknown) => void>();
  const backend = options?.backend ?? createSwBackend();
  const store = backend.store;

  const resolveKey = (input: string | MockRequest) =>
    new URL(typeof input === 'string' ? input : input.url, baseUrl).href;

  const stripSearch = (href: string) => {
    const u = new URL(href);
    u.search = '';
    return u.href;
  };

  const matchInCache = (cache: Map<string, Response>, input: string | MockRequest, ignoreSearch = false) => {
    const target = resolveKey(input);
    const exact = cache.get(target);
    if (exact) return exact.clone();
    if (!ignoreSearch) return undefined;
    const strippedTarget = stripSearch(target);
    for (const [key, res] of cache.entries()) {
      if (stripSearch(key) === strippedTarget) return res.clone();
    }
    return undefined;
  };

  const fetchMock = vi.fn(async (input: string | MockRequest) => {
    const href = resolveKey(input);
    return new Response(`body:${href}`, { status: 200 });
  });

  const cachesMock = {
    async open(name: string) {
      let bucket = store.get(name);
      if (!bucket) {
        bucket = new Map();
        store.set(name, bucket);
      }
      const cache = bucket;
      return {
        async addAll(urls: string[]) {
          await options?.onAddAll?.();
          for (const u of urls) {
            const href = resolveKey(u);
            const res = await fetchMock(href);
            cache.set(href, res);
          }
        },
        async put(req: string | MockRequest, res: Response) {
          if (options?.failPuts && resolveKey(req) !== resolveKey('./')) throw new Error('cache put failed');
          cache.set(resolveKey(req), res);
        },
      };
    },
    async keys() {
      await options?.duringKeys?.();
      return [...store.keys()];
    },
    async delete(name: string) {
      return store.delete(name);
    },
    async match(req: string | MockRequest, options?: { cacheName?: string; ignoreSearch?: boolean }) {
      const ignoreSearch = Boolean(options?.ignoreSearch);
      if (options?.cacheName) {
        const bucket = store.get(options.cacheName);
        return bucket ? matchInCache(bucket, req, ignoreSearch) : undefined;
      }
      for (const bucket of store.values()) {
        const hit = matchInCache(bucket, req, ignoreSearch);
        if (hit) return hit;
      }
      return undefined;
    },
  };

  const skipWaiting = vi.fn(async () => {});
  const claim = vi.fn(async () => {});

  const selfObj = {
    location: new URL(`${baseUrl}sw.js`),
    addEventListener(type: string, fn: (event: unknown) => void) {
      listeners.set(type, fn);
    },
    skipWaiting,
    clients: { claim },
  };

  const context = vm.createContext({
    self: selfObj,
    caches: cachesMock,
    fetch: fetchMock,
    indexedDB: backend.indexedDB,
    URL,
    Response,
  });
  vm.runInContext(swSource, context);

  return {
    store,
    fetchMock,
    skipWaiting,
    claim,
    async dispatchLifecycle(type: 'install' | 'activate') {
      const fn = listeners.get(type);
      if (!fn) throw new Error(`missing ${type} listener`);
      const pending: Promise<unknown>[] = [];
      fn({
        waitUntil(p: Promise<unknown>) {
          pending.push(p);
        },
      });
      await Promise.all(pending);
    },
    async dispatchFetch(req: MockRequest): Promise<{ response: Response | undefined; waitUntilRejected: boolean }> {
      const fn = listeners.get('fetch');
      if (!fn) throw new Error('missing fetch listener');
      const pending: Promise<unknown>[] = [];
      let responded: Promise<Response> | undefined;
      let waitUntilRejected = false;
      fn({
        request: req,
        waitUntil(p: Promise<unknown>) {
          pending.push(Promise.resolve(p).then(
            () => undefined,
            () => {
              waitUntilRejected = true;
            },
          ));
        },
        respondWith(p: Promise<Response>) {
          responded = p;
        },
      });
      const response = responded ? await responded : undefined;
      await Promise.all(pending);
      return { response, waitUntilRejected };
    },
    dispatchMessage(data: unknown) {
      listeners.get('message')?.({ data });
    },
  };
}

describe('Service Worker runtime under subdirectory deployment', () => {
  const baseUrl = 'https://shishio.x0.to/nai-tagdeck/';

  it('serves cached tutorial HTML for offline tutorial navigation under subdirectory deployment', async () => {
    const input = baseInput();
    input.bundle['tutorial/index.html'] = {
      type: 'asset',
      source: '<!doctype html><title>tutorial</title>',
    };
    const { source } = buildSwAsset(input);
    const sw = createSwHarness(source, baseUrl);
    await sw.dispatchLifecycle('install');
    await sw.dispatchLifecycle('activate');

    sw.fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    const { response } = await sw.dispatchFetch({
      url: `${baseUrl}tutorial/?scene=issue-token`,
      method: 'GET',
      mode: 'navigate',
    });
    expect(await response?.text()).toBe('<!doctype html><title>tutorial</title>');

    sw.fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    const slashless = await sw.dispatchFetch({
      url: `${baseUrl}tutorial?scene=issue-token`,
      method: 'GET',
      mode: 'navigate',
    });
    expect(slashless.response?.status).toBe(301);
    expect(slashless.response?.headers.get('location')).toBe(`${baseUrl}tutorial/?scene=issue-token`);
  });

  it('precaches subdirectory assets, matches ?v=tag-check icons from cache, and serves offline navigation', async () => {
    const { source, version } = buildSwAsset(baseInput());
    const sw = createSwHarness(source, baseUrl);
    sw.store.set('nai-tagdeck-old000000000', new Map());
    sw.store.set('other-app-cache', new Map());

    await sw.dispatchLifecycle('install');
    expect(sw.skipWaiting).not.toHaveBeenCalled();
    expect(sw.fetchMock.mock.calls.map((call) => String(call[0]))).not.toContain(baseUrl);
    const activeCache = sw.store.get(`nai-tagdeck-${version}`);
    expect(activeCache?.has(`${baseUrl}`)).toBe(true);
    expect(await activeCache?.get(`${baseUrl}`)?.clone().text()).toBe(PAGE_HTML);
    expect(new URL('./assets/index-aaaa1111.js', baseUrl).href).toBe(`${baseUrl}assets/index-aaaa1111.js`);
    expect(activeCache?.has(`${baseUrl}assets/index-aaaa1111.js`)).toBe(true);
    expect(activeCache?.has(`${baseUrl}icons/favicon-32.png`)).toBe(true);

    await sw.dispatchLifecycle('activate');
    expect(sw.claim).toHaveBeenCalledTimes(1);
    expect(sw.store.has('nai-tagdeck-old000000000')).toBe(false);
    expect(sw.store.has('other-app-cache')).toBe(true);
    expect(sw.store.has(`nai-tagdeck-${version}`)).toBe(true);

    sw.fetchMock.mockClear();

    // Query-versioned icons hit precache without network fetch
    for (const iconPath of [
      'icons/favicon-32.png?v=tag-check',
      'icons/apple-touch-icon.png?v=tag-check',
      'icons/icon-192.png?v=tag-check',
      'icons/icon-512.png?v=tag-check',
    ]) {
      const { response, waitUntilRejected } = await sw.dispatchFetch({
        url: `${baseUrl}${iconPath}`,
        method: 'GET',
        mode: 'no-cors',
      });
      expect(waitUntilRejected).toBe(false);
      expect(response?.ok).toBe(true);
      expect(await response?.text()).toBe(`body:${baseUrl}${iconPath.split('?')[0]}`);
    }
    expect(sw.fetchMock).not.toHaveBeenCalled();

    // Cross-origin NovelAI request is not intercepted
    const crossOrigin = await sw.dispatchFetch({
      url: 'https://image.novelai.net/ai/generate-image',
      method: 'GET',
      mode: 'cors',
    });
    expect(crossOrigin.response).toBeUndefined();

    // A newer page on the network must not replace this worker's offline fallback.
    const cachedPage = activeCache?.get(`${baseUrl}`);
    sw.fetchMock.mockResolvedValueOnce(new Response('newer-html', { status: 200 }));
    const onlineNav = await sw.dispatchFetch({
      url: `${baseUrl}`,
      method: 'GET',
      mode: 'navigate',
    });
    expect(onlineNav.waitUntilRejected).toBe(false);
    expect(await onlineNav.response?.text()).toBe('newer-html');
    expect(activeCache?.get(`${baseUrl}`)).toBe(cachedPage);

    // Offline navigation falls back to cached subdirectory root ('./')
    sw.fetchMock.mockRejectedValueOnce(new Error('offline'));
    const offlineNav = await sw.dispatchFetch({
      url: `${baseUrl}`,
      method: 'GET',
      mode: 'navigate',
    });
    expect(offlineNav.waitUntilRejected).toBe(false);
    expect(offlineNav.response?.ok).toBe(true);
    expect(await offlineNav.response?.text()).toBe(PAGE_HTML);
  });

  it('keeps a newer worker cache when an older waiting worker activates during its install', async () => {
    const backend = createSwBackend();
    const older = buildSwAsset(baseInput());
    const newerInput = baseInput();
    newerInput.bundle['index.html'] = { type: 'asset', source: '<!doctype html><script src="./assets/index-aaaa1111.js"></script><title>v2</title>' };
    const newer = buildSwAsset(newerInput);
    expect(older.version).not.toBe(newer.version);

    const oldSw = createSwHarness(older.source, baseUrl, { backend });
    await oldSw.dispatchLifecycle('install');

    let releaseNewer = () => {};
    const gate = new Promise<void>((resolve) => {
      releaseNewer = resolve;
    });
    const newSw = createSwHarness(newer.source, baseUrl, { backend, onAddAll: () => gate });
    const installing = newSw.dispatchLifecycle('install');
    await vi.waitFor(() => expect(backend.store.has(`nai-tagdeck-${newer.version}`)).toBe(true));
    backend.store.set('nai-tagdeck-ancient', new Map());

    await oldSw.dispatchLifecycle('activate');
    expect(backend.store.has('nai-tagdeck-ancient')).toBe(false);
    expect(backend.store.has(`nai-tagdeck-${older.version}`)).toBe(true);
    expect(backend.store.has(`nai-tagdeck-${newer.version}`)).toBe(true);

    releaseNewer();
    await installing;
    expect(await backend.store.get(`nai-tagdeck-${newer.version}`)?.get(baseUrl)?.text()).toContain('<title>v2</title>');
  });

  it('keeps a cache created while the activating worker is listing caches', async () => {
    const backend = createSwBackend();
    const older = buildSwAsset(baseInput());
    const newerInput = baseInput();
    newerInput.bundle['index.html'] = {
      type: 'asset',
      source: '<!doctype html><script src="./assets/index-aaaa1111.js"></script><title>v3</title>',
    };
    const newer = buildSwAsset(newerInput);
    let startNewer = () => Promise.resolve();
    const oldSw = createSwHarness(older.source, baseUrl, {
      backend,
      duringKeys: () => startNewer(),
    });
    await oldSw.dispatchLifecycle('install');
    const newSw = createSwHarness(newer.source, baseUrl, { backend });
    startNewer = () => newSw.dispatchLifecycle('install');
    backend.store.set('nai-tagdeck-ancient', new Map());

    await oldSw.dispatchLifecycle('activate');
    expect(backend.store.has('nai-tagdeck-ancient')).toBe(false);
    expect(backend.store.has(`nai-tagdeck-${older.version}`)).toBe(true);
    expect(backend.store.has(`nai-tagdeck-${newer.version}`)).toBe(true);
    expect(await backend.store.get(`nai-tagdeck-${newer.version}`)?.get(baseUrl)?.text()).toContain('<title>v3</title>');
  });

  it('activates the new worker only after skip-waiting, and a failed cache write still returns the response', async () => {
    const { source } = buildSwAsset(baseInput());
    const sw = createSwHarness(source, baseUrl, { failPuts: true });
    await sw.dispatchLifecycle('install');
    expect(sw.skipWaiting).not.toHaveBeenCalled();

    sw.dispatchMessage({ type: 'skip-waiting' });
    expect(sw.skipWaiting).toHaveBeenCalledTimes(1);

    const asset = await sw.dispatchFetch({
      url: `${baseUrl}icons/extra.png`,
      method: 'GET',
      mode: 'cors',
    });
    expect(asset.waitUntilRejected).toBe(false);
    expect(asset.response?.ok).toBe(true);
    expect(await asset.response?.text()).toBe(`body:${baseUrl}icons/extra.png`);

    const page = await sw.dispatchFetch({
      url: `${baseUrl}`,
      method: 'GET',
      mode: 'navigate',
    });
    expect(page.waitUntilRejected).toBe(false);
    expect(page.response?.ok).toBe(true);
  });
});
