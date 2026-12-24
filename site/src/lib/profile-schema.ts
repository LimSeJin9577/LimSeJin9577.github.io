import { parse } from 'yaml';
import { z } from 'astro/zod';

const text = z.string().trim().min(1);
const httpsUrl = z.url({ protocol: /^https$/, error: 'https:// 로 시작하는 주소여야 합니다' });
const id = z.string().regex(/^[a-z0-9-]+$/, '영문 소문자, 숫자, 하이픈만 쓸 수 있습니다');
const draft = z.boolean().default(false);

// strictObject: 오타 난 키(예: perod)를 조용히 무시하지 않고 빌드에서 잡는다.
const schema = z.strictObject({
  name: text,
  nameEn: text,
  handle: text,
  affiliation: text,
  location: text,
  /** 로비에서 처음 보이는 인사말 */
  greeting: text,
  tagline: text,
  intro: z.array(text).min(1),
  links: z.array(z.strictObject({ label: text, url: httpsUrl })),
  career: z.array(
    z.strictObject({
      org: text,
      role: text.optional(),
      period: text.optional(),
      summary: text.optional(),
      highlights: z.array(text).default([]),
      draft,
    }),
  ),
  skills: z.array(
    z.strictObject({ name: text, note: text, evidence: z.array(id).default([]), draft }),
  ),
  interests: z.array(z.strictObject({ name: text, note: text, draft })),
  projects: z.array(
    z.strictObject({
      id,
      name: text,
      summary: text,
      tags: z.array(text).default([]),
      team: text.optional(),
      url: httpsUrl.optional(),
      featured: z.boolean().default(false),
      draft,
    }),
  ),
});

export type Profile = z.infer<typeof schema>;

function fail(lines: string[]): never {
  throw new Error(`\n\nsrc/data/profile.yaml 을 확인해 주세요.\n${lines.map((l) => `  - ${l}`).join('\n')}\n`);
}

/** 공개 항목에 있으면 안 되는 문자열. 실수로 올리는 것을 막는 마지막 그물이다. */
const forbidden: [RegExp, string][] = [
  [/TODO/, '공개 항목에 TODO가 남아 있습니다. 내용을 채우거나 draft: true 를 붙이세요'],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/, '이메일 주소로 보이는 값은 공개하지 않습니다'],
  [/(?:\+?82[-\s]?|0)1\d[-.\s]?\d{3,4}[-.\s]?\d{4}/, '전화번호로 보이는 값은 공개하지 않습니다'],
];

export function parseProfile(source: string): Profile {
  let data: unknown;
  try {
    data = parse(source);
  } catch (error) {
    fail([`YAML 문법 오류: ${error instanceof Error ? error.message : String(error)}`]);
  }
  const result = schema.safeParse(data);
  if (!result.success) {
    fail(result.error.issues.map((i) => `${i.path.join('.') || '(최상위)'}: ${i.message}`));
  }
  const live = <T extends { draft: boolean }>(items: T[]): T[] => items.filter((i) => !i.draft);
  const p = result.data;
  const profile: Profile = {
    ...p,
    career: live(p.career),
    skills: live(p.skills),
    interests: live(p.interests),
    projects: live(p.projects),
  };

  const problems: string[] = [];
  const walk = (value: unknown, path: string): void => {
    if (typeof value === 'string') {
      for (const [pattern, message] of forbidden) {
        if (pattern.test(value)) problems.push(`${path}: ${message}`);
      }
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) walk(v, path ? `${path}.${k}` : k);
    }
  };
  walk(profile, '');

  const ids = profile.projects.map((x) => x.id);
  for (const dup of ids.filter((x, i) => ids.indexOf(x) !== i)) {
    problems.push(`projects: id "${dup}" 가 두 번 나옵니다`);
  }
  for (const s of profile.skills) {
    for (const e of s.evidence.filter((e) => !ids.includes(e))) {
      problems.push(`skills "${s.name}": evidence "${e}" 와 같은 id의 공개 프로젝트가 없습니다`);
    }
  }
  if (problems.length) fail(problems);
  return profile;
}
