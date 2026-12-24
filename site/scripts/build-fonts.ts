/**
 * 사이트에 실제로 나오는 글자만 남긴 폰트를 만든다. 한글 폰트 전체는 굵기 하나에 수백 KB지만
 * 쓰는 글자만 추리면 수십 KB다. 글을 추가하면 다음 dev/build 때 자동으로 다시 만들어진다.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'src/generated/fonts');
const sources = new Set(['.astro', '.md', '.mdx', '.yaml', '.ts']);

const ascii = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
const chars = new Set(`${ascii}·…–—‘’“”→←↑↓×°년월일0123456789`);
for (const entry of readdirSync(join(root, 'src'), { recursive: true, withFileTypes: true })) {
  const path = join(entry.parentPath, entry.name);
  if (!entry.isFile() || !sources.has(extname(entry.name)) || path.includes('generated')) continue;
  for (const ch of readFileSync(path, 'utf8')) if (ch >= ' ') chars.add(ch);
}
const text = [...chars].sort().join('');

const modules = join(root, 'node_modules');
const fonts = [
  { from: '@expo-google-fonts/gowun-batang/400Regular/GowunBatang_400Regular.ttf', to: 'serif-400.woff2', text },
  { from: '@expo-google-fonts/gowun-batang/700Bold/GowunBatang_700Bold.ttf', to: 'serif-700.woff2', text },
  { from: '@expo-google-fonts/gowun-dodum/400Regular/GowunDodum_400Regular.ttf', to: 'sans-400.woff2', text },
  { from: '@ibm/plex-mono/fonts/complete/woff2/IBMPlexMono-Regular.woff2', to: 'mono-400.woff2', text: `${ascii}·…→←│├└─×` },
];
mkdirSync(out, { recursive: true });
for (const f of fonts) {
  const subset = await subsetFont(readFileSync(join(modules, f.from)), f.text, { targetFormat: 'woff2' });
  writeFileSync(join(out, f.to), subset);
  console.log(`[fonts] ${f.to} ${(subset.length / 1024).toFixed(1)} KB`);
}
