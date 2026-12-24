/**
 * 빌드 결과를 배포하기 전에 검사한다. 하나라도 어긋나면 실패한다.
 * - 모든 페이지에 CSP가 있고, CSP가 막을 인라인 코드가 없다
 * - 외부 주소에서 무언가를 불러오지 않는다
 * - 내부 링크가 끊기지 않았다
 * - 용량 한도를 넘지 않는다
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { slots } from '../src/lib/photo-slots.ts';
import { CSP, site } from '../src/lib/site.ts';
import { LAB_CSP } from '../src/lib/labs.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = `${resolvePath(root, process.env['OUT_DIR'] ?? 'dist')}/`;
const problems: string[] = [];
const files = readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile())
  .map((e) => relative(dist, join(e.parentPath, e.name)));
const read = (f: string) => readFileSync(join(dist, f), 'utf8');
const gz = (f: string) => gzipSync(readFileSync(join(dist, f)), { level: 9 }).length;
const unescape = (s: string) => s.replaceAll('&#39;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');

const pages = files.filter((f) => f.endsWith('.html'));
const idsOf = new Map(pages.map((f) => [f, new Set([...read(f).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!))]));

/** "/a/b/#c" → dist 안의 파일 */
function resolve(path: string): string | null {
  const clean = decodeURIComponent(path.split(/[?#]/)[0]!).replace(/^\//, '');
  for (const f of [clean, join(clean, 'index.html')]) {
    if (existsSync(join(dist, f)) && statSync(join(dist, f)).isFile()) return f;
  }
  return null;
}

for (const page of pages) {
  const html = read(page);
  const bad = (message: string) => problems.push(`${page}: ${message}`);
  const isLab = !html.includes('data-site-page');
  const csp = unescape(/http-equiv="Content-Security-Policy" content="([^"]+)"/i.exec(html)?.[1] ?? '');
  if (csp !== (isLab ? LAB_CSP : CSP)) bad('CSP가 없거나 다릅니다');

  // 무언가를 불러오는 속성은 전부 같은 출처여야 한다. 링크(a href)는 불러오지 않으므로 괜찮다.
  for (const m of html.matchAll(/<(?:script|img|iframe|source|video|audio|embed|object|link)\b[^>]*?\s(?:src|srcset|href|data)="([^"]+)"[^>]*>/gi)) {
    const loads = !/rel="(?:canonical|alternate|me)"/.test(m[0]);
    if (loads && /^(?:[a-z]+:)?\/\//i.test(m[1]!)) bad(`외부에서 불러옵니다: ${m[1]}`);
  }
  if (isLab) continue;

  if (/<script(?![^>]*\ssrc=)[^>]*>/i.test(html)) bad('인라인 스크립트가 있습니다');
  if (/<style[\s>]/i.test(html)) bad('인라인 <style>이 있습니다');
  const tags = html.match(/<[a-z][^>]*>/gi) ?? [];
  if (tags.some((t) => /\sstyle="/i.test(t))) bad('style 속성이 있습니다');
  if (tags.some((t) => /\son[a-z]+="/i.test(t))) bad('인라인 이벤트 핸들러가 있습니다');
  for (const frame of html.match(/<iframe[^>]*>/gi) ?? []) {
    if (!/\ssandbox="allow-scripts"/.test(frame)) bad('iframe의 sandbox가 allow-scripts 하나가 아닙니다');
    if (!/\stitle="[^"]+"/.test(frame)) bad('iframe에 title이 없습니다');
  }
  for (const a of html.match(/<a\s[^>]*>/gi) ?? []) {
    const href = unescape(/\shref="([^"]*)"/.exec(a)?.[1] ?? '');
    if (/^https?:/.test(href)) {
      if (!href.startsWith(site.url) && !/rel="[^"]*noopener[^"]*noreferrer/.test(a)) bad(`rel이 빠진 외부 링크: ${href}`);
    } else if (/^[a-z]+:/i.test(href)) {
      bad(`허용하지 않는 주소: ${href}`);
    } else {
      const target = href.startsWith('#') ? page : resolve(href);
      const hash = decodeURIComponent(href.split('#')[1] ?? '');
      if (!target) bad(`끊긴 링크: ${href}`);
      else if (hash && !idsOf.get(target)?.has(hash)) bad(`없는 위치로 가는 링크: ${href}`);
    }
  }
}

for (const css of files.filter((f) => f.endsWith('.css'))) {
  if (/url\(["']?(?:https?:)?\/\//.test(read(css)) || /@import/.test(read(css))) problems.push(`${css}: 외부 자원을 부릅니다`);
}

/** 페이지가 처음에 받는 JS. 정적 import를 끝까지 따라가고 동적 import는 뺀다. */
function initialScripts(page: string): Set<string> {
  const seen = new Set<string>();
  const visit = (f: string) => {
    if (seen.has(f)) return;
    seen.add(f);
    for (const m of read(f).matchAll(/(?:^|[;}\s])(?:import|export)(?:[\w*{}\s,$]*from)?\s*["'](\.[^"']+)["']/g)) {
      visit(join(f, '..', m[1]!));
    }
  };
  for (const m of read(page).matchAll(/<script[^>]*\ssrc="\/([^"]+)"/g)) visit(m[1]!);
  return seen;
}

const KB = 1024;
const sum = (list: Iterable<string>) => [...list].reduce((n, f) => n + gz(f), 0);
const home = initialScripts('index.html');
const wasm = files.filter((f) => f.endsWith('.wasm'));
const report: [string, number, number][] = [
  ['첫 화면 초기 JS (gzip)', sum(home), 50 * KB],
  ['WASM (gzip)', sum(wasm), 150 * KB],
  ['전체 CSS (gzip)', sum(files.filter((f) => f.endsWith('.css'))), 20 * KB],
  // woff2는 이미 압축된 형식이라 파일 크기 그대로가 전송량이다.
  ['폰트', files.filter((f) => f.endsWith('.woff2')).reduce((n, f) => n + statSync(join(dist, f)).size, 0), 300 * KB],
];
for (const [name, size, limit] of report) {
  console.log(`${name}: ${(size / KB).toFixed(1)} KB / ${limit / KB} KB`);
  if (size > limit) problems.push(`${name} 한도를 넘었습니다`);
}
// 사진: 자리마다 정해 둔 한도를 가장 큰 AVIF로 확인한다.
const avif = files.filter((f) => f.endsWith('.avif'));
for (const [name, slot] of Object.entries(slots)) {
  const sizes = avif.filter((f) => f.startsWith(`_astro/${name}.`)).map((f) => statSync(join(dist, f)).size);
  if (!sizes.length) continue;
  const largest = Math.max(...sizes);
  console.log(`사진 ${name}: ${(largest / KB).toFixed(0)} KB / ${slot.maxBytes / KB} KB`);
  if (largest > slot.maxBytes) problems.push(`사진 ${name} 이(가) 한도를 넘었습니다`);
}
for (const f of files.filter((f) => f.startsWith('_astro/') && /\.(?:png|jpe?g|webp|avif)$/.test(f))) {
  if (statSync(join(dist, f)).size > 900 * KB) problems.push(`${f}: 원본 사진이 그대로 들어간 것 같습니다`);
}
const lazy = files.filter((f) => f.endsWith('.js') && f.startsWith('_astro/') && !home.has(f));
console.log(`나중에 받는 JS: ${lazy.map((f) => `${f} ${(gz(f) / KB).toFixed(1)} KB`).join(', ')}`);
if (process.env['CI'] && !wasm.length) problems.push('WASM이 결과에 없습니다');

if (problems.length) {
  console.error(`\n${problems.map((p) => `✗ ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(`페이지 ${pages.length}개 검사 통과`);
