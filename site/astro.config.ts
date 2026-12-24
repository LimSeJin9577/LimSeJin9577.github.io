import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import type { AstroIntegration } from 'astro';
import { defineConfig } from 'astro/config';
import { codeTheme, classTransformer } from './src/lib/code.ts';
import { hardenLab } from './src/lib/labs.ts';
import { hardenBuiltLabs } from './scripts/lib/harden-labs.ts';

/** public/labs 의 HTML에 CSP를 넣는다. 개발 서버와 빌드 결과가 똑같이 동작하게 두 곳에서 처리한다. */
const labs: AstroIntegration = {
  name: 'harden-labs',
  hooks: {
    'astro:server:setup': ({ server }) => {
      server.middlewares.use((req, res, next) => {
        const match = /^\/labs\/([a-z0-9-]+)\/index\.html(?:\?|$)/.exec(req.url ?? '');
        if (!match) return next();
        try {
          const html = readFileSync(join(process.cwd(), 'public/labs', match[1]!, 'index.html'), 'utf8');
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(hardenLab(html));
        } catch {
          next();
        }
      });
    },
    'astro:build:done': ({ dir }) => hardenBuiltLabs(dir),
  },
};

export default defineConfig({
  site: 'https://limsejin9577.github.io',
  output: 'static',
  outDir: process.env['OUT_DIR'] ?? 'dist',
  trailingSlash: 'ignore',
  integrations: [mdx(), sitemap(), labs],
  markdown: {
    shikiConfig: { theme: codeTheme, transformers: [classTransformer] },
  },
  build: { inlineStylesheets: 'never' },
  devToolbar: { enabled: false },
  vite: {
    // CSP가 인라인 스크립트와 data: URL을 막는다. 전부 파일로 내보낸다.
    build: { assetsInlineLimit: 0 },
    // 테스트에서 저장소의 사진 폴더를 건드리지 않고 다른 폴더로 빌드할 수 있게 한다.
    resolve: { alias: { '@photos': resolve(process.env['PHOTOS_DIR'] ?? 'src/assets/photos') } },
  },
});
