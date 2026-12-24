import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { hardenLab } from '../../src/lib/labs.ts';

export function hardenBuiltLabs(dist: URL): void {
  const labs = new URL('labs/', dist);
  if (!existsSync(labs)) return;
  for (const entry of readdirSync(labs, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.html?$/.test(entry.name)) continue;
    const path = `${entry.parentPath}/${entry.name}`;
    const html = readFileSync(path, 'utf8');
    // /labs/index.html 은 Astro가 만든 목록 페이지다. 이미 더 엄격한 CSP가 있다.
    if (html.includes('data-site-page')) continue;
    writeFileSync(path, hardenLab(html));
  }
}
