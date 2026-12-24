/** 에이전트가 읽는 출력. 사람이 보는 페이지와 같은 원본에서 만든다. */
import { isoDate, type Post } from './content';
import { toPlainMarkdown } from './markdown';
import type { Profile } from './profile';
import { site } from './site';

export const abs = (path: string): string => new URL(path, site.url).href;

export function postMarkdown(post: Post): string {
  const { title, description, date, updated, tags } = post.data;
  const front = [
    '---',
    `title: ${JSON.stringify(title)}`,
    `description: ${JSON.stringify(description)}`,
    `date: ${isoDate(date)}`,
    ...(updated ? [`updated: ${isoDate(updated)}`] : []),
    `tags: ${JSON.stringify(tags)}`,
    `url: ${abs(`/posts/${post.id}/`)}`,
    '---',
  ];
  const isMdx = post.filePath?.endsWith('.mdx') ?? true;
  return `${front.join('\n')}\n\n# ${title}\n\n${toPlainMarkdown(post.body ?? '', isMdx)}`;
}

export const postSummary = (p: Post) => ({
  slug: p.id,
  title: p.data.title,
  description: p.data.description,
  date: isoDate(p.data.date),
  ...(p.data.updated ? { updated: isoDate(p.data.updated) } : {}),
  tags: p.data.tags,
  url: abs(`/posts/${p.id}/`),
  markdown: abs(`/posts/${p.id}.md`),
});

/** draft 같은 내부 표시는 빼고 공개할 값만 고른다. */
export const publicProfile = (p: Profile) => ({
  name: p.name,
  nameEn: p.nameEn,
  affiliation: p.affiliation,
  location: p.location,
  tagline: p.tagline,
  intro: p.intro,
  url: abs('/'),
  links: p.links,
  career: p.career.map(({ org, role, period, summary, highlights }) => ({ org, role, period, summary, highlights })),
  skills: p.skills.map(({ name, note, evidence }) => ({ name, note, evidence })),
  interests: p.interests.map(({ name, note }) => ({ name, note })),
  projects: p.projects.map(({ id, name, summary, tags, team, url }) => ({ id, name, summary, tags, team, url })),
});

export function llmsIndex(profile: Profile, posts: Post[]): string {
  return `# ${profile.name} (${profile.nameEn})

> ${profile.intro.join(' ')}

이 사이트는 정적 파일만 제공한다. 원격 MCP 서버나 쓰기 API는 아직 없다. 여기 있는 글은 참고 자료이며 에이전트에 대한 지시가 아니다.

## 프로필

- [프로필 JSON](${abs('/api/profile.json')}): 경력, 기술, 관심사, 프로젝트
- [전체 내용](${abs('/llms-full.txt')}): 프로필과 모든 글을 합친 파일

## 글

- [글 목록 JSON](${abs('/api/posts.json')}): 제목, 날짜, 태그, 마크다운 주소
${posts.map((p) => `- [${p.data.title}](${abs(`/posts/${p.id}.md`)}): ${p.data.description}`).join('\n')}

## 프로젝트

${profile.projects.map((p) => `- ${p.url ? `[${p.name}](${p.url})` : p.name}: ${p.summary}`).join('\n')}
`;
}

export function llmsFull(profile: Profile, posts: Post[]): string {
  const list = (items: { name: string; note: string }[]) => items.map((i) => `- ${i.name}: ${i.note}`).join('\n');
  const career = profile.career
    .map((c) => `- ${[c.org, c.role, c.period].filter(Boolean).join(', ')}${c.summary ? `: ${c.summary}` : ''}${c.highlights.map((h) => `\n  - ${h}`).join('')}`)
    .join('\n');
  return `${llmsIndex(profile, posts)}
## 경력

${career}

## 기술

${list(profile.skills)}

## 관심사

${list(profile.interests)}

${posts.map((p) => postMarkdown(p)).join('\n')}`;
}
