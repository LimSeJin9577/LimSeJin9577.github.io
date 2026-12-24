import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { getCollection, type CollectionEntry } from 'astro:content';

export type Post = CollectionEntry<'posts'>;
export type Lab = CollectionEntry<'labs'>;

const SLUG = /^[a-z0-9-]+$/;

function assertSlug(kind: string, id: string): void {
  if (!SLUG.test(id)) {
    throw new Error(
      `\n\n${kind} 파일 이름 "${id}" 을(를) 바꿔 주세요. 파일 이름이 곧 주소라서 영문 소문자, 숫자, 하이픈만 쓸 수 있습니다.\n`,
    );
  }
}

const newestFirst = (a: { data: { date: Date }; id: string }, b: { data: { date: Date }; id: string }) =>
  b.data.date.getTime() - a.data.date.getTime() || a.id.localeCompare(b.id);

/** 공개 글. 초안은 `npm run dev`에서만 보인다. */
export async function getPosts(): Promise<Post[]> {
  const posts = await getCollection('posts', ({ data }) => import.meta.env.DEV || !data.draft);
  for (const p of posts) assertSlug('글', p.id);
  return posts.sort(newestFirst);
}

/** 기계가 읽는 출력용. 개발 서버에서도 초안을 넣지 않는다. */
export async function getPublishedPosts(): Promise<Post[]> {
  return (await getPosts()).filter((p) => !p.data.draft);
}

export async function getLabs(): Promise<Lab[]> {
  const labs = await getCollection('labs', ({ data }) => import.meta.env.DEV || !data.draft);
  for (const lab of labs) {
    assertSlug('랩', lab.id);
    if (!existsSync(join(process.cwd(), 'public', 'labs', lab.id, 'index.html'))) {
      throw new Error(
        `\n\n랩 "${lab.id}" 의 파일이 없습니다. public/labs/${lab.id}/index.html 을 만들어 주세요.\n`,
      );
    }
  }
  return labs.sort(newestFirst);
}

const korean = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'long', timeZone: 'UTC' });
export const formatDate = (d: Date): string => korean.format(d);
export const isoDate = (d: Date): string => d.toISOString().slice(0, 10);

/** 한국어 기준 분당 500자 정도로 잡은 읽기 시간. */
export function readingMinutes(body: string): number {
  const prose = body.replace(/```[\s\S]*?```/g, '').replace(/\s+/g, '');
  return Math.max(1, Math.round(prose.length / 500));
}
