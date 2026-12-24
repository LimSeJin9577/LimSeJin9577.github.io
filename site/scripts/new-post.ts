/** npm run new:post "제목" [주소] */
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const [title, slugArg] = process.argv.slice(2);
if (!title?.trim()) {
  console.error('사용법: npm run new:post "글 제목" [주소-영문]');
  process.exit(1);
}
const now = new Date();
const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
const fromTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
// 한글 제목에서 영문 조각만 남으면 주소로 쓰기 애매하다. 그럴 때는 날짜를 쓴다.
const slug = slugArg ?? (/[^\x00-\x7f]/.test(title) || !fromTitle ? `post-${today}` : fromTitle);
if (!/^[a-z0-9-]+$/.test(slug)) {
  console.error(`주소 "${slug}" 에는 영문 소문자, 숫자, 하이픈만 쓸 수 있습니다.`);
  process.exit(1);
}
const dir = new URL('../src/content/posts/', import.meta.url);
if (['mdx', 'md'].some((ext) => existsSync(new URL(`${slug}.${ext}`, dir)))) {
  console.error(`이미 있는 글입니다: ${slug}. 두 번째 인자로 다른 주소를 주세요. 예: npm run new:post "${title}" my-slug`);
  process.exit(1);
}
const file = new URL(`${slug}.mdx`, dir);
writeFileSync(
  file,
  `---
title: ${JSON.stringify(title.trim())}
description: "목록과 검색 결과에 나올 한 문장"
date: ${today}
tags: []
draft: true
---

여기에 씁니다. 다 쓰면 위의 draft 줄을 지우세요.
`,
  { flag: 'wx' },
);
console.log(`만들었습니다: ${fileURLToPath(file)}\n미리 보기: npm run dev 실행 후 http://localhost:4321/posts/${slug}/`);
