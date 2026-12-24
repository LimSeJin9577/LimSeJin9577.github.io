import type { Post } from './content';
import type { FlowEdge, FlowNode } from './flow';
import type { Profile } from './profile';

export interface Step {
  who: string;
  text: string;
  /** 이 순간 켜지는 그림의 노드와 선 */
  focus: string;
  flow: string;
  link?: { href: string; label: string };
}
export interface Question {
  ask: string;
  steps: Step[];
}

export const nodes: FlowNode[] = [
  { id: 'ask', label: '질문', x: 0, y: 0 },
  { id: 'plan', label: '계획', x: 1, y: 0 },
  { id: 'tool', label: '도구', x: 2, y: 0 },
  { id: 'answer', label: '답', x: 0, y: 1.1 },
  { id: 'memory', label: '기억', x: 1, y: 1.1 },
  { id: 'check', label: '검증', x: 2, y: 1.1 },
];
export const edges: FlowEdge[] = [
  ['ask', 'plan'],
  ['plan', 'tool'],
  ['tool', 'check'],
  ['check', 'memory'],
  ['memory', 'plan'],
  ['memory', 'answer'],
];

const walk = (ask: string, plan: string, tool: [string, string], check: string, memory: string, answer: string, link: Step['link']): Question => ({
  ask,
  steps: [
    { who: '계획', text: plan, focus: 'ask plan', flow: 'ask>plan' },
    { who: tool[0], text: tool[1], focus: 'plan tool', flow: 'plan>tool' },
    { who: '검증', text: check, focus: 'tool check', flow: 'tool>check' },
    { who: '기억', text: memory, focus: 'check memory', flow: 'check>memory' },
    { who: '답', text: answer, focus: 'memory answer', flow: 'memory>answer', ...(link ? { link } : {}) },
  ],
});

/** 답은 전부 사이트의 실제 자료에서 가져온다. 순서만 미리 짜 둔 것이다. */
export function questions(profile: Profile, posts: Post[]): Question[] {
  const out: Question[] = [];
  const project = profile.projects.find((p) => p.featured) ?? profile.projects[0];
  if (project) {
    out.push(walk(
      '대표 작업 하나만 보여 주세요',
      '프로젝트 목록부터 봅니다.',
      ['/api/profile.json', `공개된 프로젝트 ${profile.projects.length}개를 읽고 하나를 고릅니다.`],
      '설명과 저장소 주소가 있는지 확인합니다.',
      '무엇을 왜 골랐는지 적어 둡니다.',
      `${project.name}입니다. ${project.summary}`,
      { href: `/about/#project-${project.id}`, label: '자세히 보기' },
    ));
  }
  const post = posts[0];
  if (post) {
    out.push(walk(
      '요즘은 무슨 글을 쓰나요',
      '글 목록을 날짜순으로 봅니다.',
      ['/api/posts.json', `글 ${posts.length}편 중 맨 앞의 것을 펼칩니다.`],
      '초안이 아닌지, 날짜가 맞는지 확인합니다.',
      '어떤 글을 읽었는지 표시해 둡니다.',
      `「${post.data.title}」입니다. ${post.data.description}`,
      { href: `/posts/${post.id}/`, label: '읽으러 가기' },
    ));
  }
  const skill = profile.skills[0];
  if (skill) {
    out.push(walk(
      '무엇을 할 줄 아나요',
      '기술 목록을 근거와 함께 봅니다.',
      ['/api/profile.json', `${profile.skills.length}가지 항목을 읽습니다.`],
      '항목마다 근거가 되는 저장소가 붙어 있는지 확인합니다.',
      '근거가 있는 항목만 남깁니다.',
      `${profile.skills.map((s) => s.name).join(', ')}입니다.`,
      { href: '/about/#skills', label: '근거 보기' },
    ));
  }
  return out;
}
