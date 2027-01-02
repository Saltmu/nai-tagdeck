/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { defineConfig, type Plugin, type ProxyOptions } from 'vite';
import { configDefaults } from 'vitest/config';
import react from '@vitejs/plugin-react';

// 本番ビルドだけに CSP を埋め込む（開発サーバーは HMR 用のインラインスクリプトを使うため）。
// 生成画像は blob: URL なので img-src に data: は要らない。
// connect-src は NovelAI API とローカル sd-server（ループバック限定）のみ許可する。
// frame-ancestors は meta では無視される。HTTP ヘッダー側は deploy/htaccess.example に書く。
export const CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' blob:",
  "connect-src 'self' https://image.novelai.net http://127.0.0.1:* http://localhost:* https://127.0.0.1:* https://localhost:*",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
] as const;

export const CSP_META = CSP_DIRECTIVES.join('; ');
export const CSP_HEADER = `${CSP_META}; frame-ancestors 'none'`;

export function isLoopbackAddress(address: string | undefined): boolean {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

/**
 * 開発サーバー経由で /sdcpp/* をローカル sd-server へ中継する任意プロキシ。
 * 既定では無効（`SD_SERVER_PROXY=1` 指定時のみ有効）。
 * `sd-server` の `server_access.cpp` は Origin と Host の一致を検証するため
 * `changeOrigin: false` で Host を保持しつつ、ループバック以外からのアクセスを 403 で遮断する。
 */
export function createSdServerProxy(enabled = process.env.SD_SERVER_PROXY === '1'): Record<string, ProxyOptions> | undefined {
  if (!enabled) return undefined;
  return {
    '/sdcpp': {
      target: 'http://127.0.0.1:8368',
      changeOrigin: false,
      bypass(req, res) {
        if (isLoopbackAddress(req.socket?.remoteAddress)) return undefined;
        if (!res) return false;
        res.statusCode = 403;
        res.end('Forbidden: sd-server proxy is restricted to loopback clients');
        return req.url ?? '/';
      },
    },
  };
}

function cspPlugin(): Plugin {
  return {
    name: 'nai-tagdeck-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP_META}" />`,
      );
    },
  };
}

const PRECACHE_EXCLUDE = new Set(['sitemap.xml', 'robots.txt']);

export function isPrecacheExcludedPublicFile(name: string): boolean {
  return PRECACHE_EXCLUDE.has(name) || name.startsWith('models/');
}
const PRECACHE_CHUNK_EXCLUDE_RE = /(?:^|\/)(?:group\d+-shard\d+of\d+|model\.min)[^/]*\.js$/;

export function isPrecacheExcludedChunk(name: string): boolean {
  return PRECACHE_CHUNK_EXCLUDE_RE.test(name);
}

export type SwBundleEntry =
  | { type: 'chunk'; code: string }
  | { type: 'asset'; source: string | Uint8Array };

export interface SwBuildInput {
  bundle: Record<string, SwBundleEntry>;
  publicFiles: Record<string, Uint8Array | string>;
  template: string;
}

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listFiles(join(dir, e.name)) : [join(dir, e.name)],
  );
}

function readPublicFiles(dir = 'public'): Record<string, Uint8Array> {
  const result: Record<string, Uint8Array> = {};
  for (const filePath of listFiles(dir)) {
    const rel = relative(dir, filePath).split('\\').join('/');
    result[rel] = readFileSync(filePath);
  }
  return result;
}

/** ビルド成果物・public 配下の実ファイル・テンプレート内容から SW 版とプリキャッシュ一覧を組み立てる。 */
export function buildSwAsset({ bundle, publicFiles, template }: SwBuildInput): {
  version: string;
  precache: string[];
  source: string;
} {
  const bundleNames = Object.keys(bundle).sort();
  const indexEntry = bundle['index.html'];
  const offlineHtml =
    indexEntry?.type === 'asset'
      ? typeof indexEntry.source === 'string'
        ? indexEntry.source
        : new TextDecoder().decode(indexEntry.source)
      : '';
  const tutorialEntry = bundle['tutorial/index.html'];
  const offlineTutorialHtml =
    tutorialEntry?.type === 'asset'
      ? typeof tutorialEntry.source === 'string'
        ? tutorialEntry.source
        : new TextDecoder().decode(tutorialEntry.source)
      : '';
  const precachePublicNames = Object.keys(publicFiles)
    .filter((name) => !isPrecacheExcludedPublicFile(name))
    .sort();
  // ページ本体は一覧に入れない。インストール時の別リクエストにすると、埋め込みと違う HTML を掴む。
  const precache = [
    ...bundleNames
      .filter((name) => name !== 'index.html' && name !== 'tutorial/index.html' && !isPrecacheExcludedChunk(name))
      .map((name) => `./${name}`),
    ...precachePublicNames.map((name) => `./${name}`),
  ];

  const hash = createHash('sha256');
  hash.update('template\0');
  hash.update(template);
  hash.update('\0precache\0');
  hash.update(precache.join('\n'));
  for (const name of bundleNames) {
    const entry = bundle[name];
    if (!entry) continue;
    hash.update(`\0bundle:${name}\0`);
    hash.update(entry.type === 'chunk' ? entry.code : entry.source);
  }
  for (const name of precachePublicNames) {
    const content = publicFiles[name];
    if (content === undefined) continue;
    hash.update(`\0public:${name}\0`);
    hash.update(content);
  }

  const version = hash.digest('hex').slice(0, 12);
  const source = template
    .replace('__VERSION__', version)
    .replace('__PRECACHE__', JSON.stringify(precache))
    .replace('__OFFLINE_HTML__', () => JSON.stringify(offlineHtml))
    .replace('__OFFLINE_TUTORIAL_HTML__', () => JSON.stringify(offlineTutorialHtml));

  return { version, precache, source };
}

/** src/sw-template.js から、ビルド結果の一覧を埋め込んだ dist/sw.js を作る。 */
function swPlugin(): Plugin {
  return {
    name: 'nai-tagdeck-sw',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const publicFiles = readPublicFiles('public');
      const template = readFileSync('src/sw-template.js', 'utf-8');
      const { source } = buildSwAsset({ bundle, publicFiles, template });
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  // レンタルサーバーのサブディレクトリにも置けるよう相対パスで出力する
  base: './',
  plugins: [react(), cspPlugin(), swPlugin()],
  server: {
    proxy: createSdServerProxy(),
  },
  // preview サーバーへ開発用プロキシを継承させない。
  preview: {
    proxy: {},
  },
  build: {
    sourcemap: false,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        tutorial: resolve(import.meta.dirname, 'tutorial/index.html'),
      },
    },
  },
  test: {
    environment: 'node',
    setupFiles: ['./tests/setup.ts'],
    exclude: [...configDefaults.exclude, '**/*.local/**'],
  },
});
