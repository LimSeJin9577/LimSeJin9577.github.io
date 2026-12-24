import type { Graph, GraphNode, GraphPayload, GraphTask } from '../scripts/graph/types';
import type { Post } from './content';
import type { Profile } from './profile';

class Builder {
  readonly nodes: GraphNode[] = [];
  readonly edges: [number, number][] = [];
  readonly tasks: GraphTask[] = [];

  node(node: GraphNode): number {
    return this.nodes.push(node) - 1;
  }

  link(...pairs: [number, number][]): void {
    this.edges.push(...pairs);
  }

  task(task: GraphTask): void {
    for (const i of task.path) {
      const node = this.nodes[i];
      if (!node?.narrow) {
        throw new Error(`그래프 태스크 "${task.label}" 경로의 "${node?.label ?? i}" 노드에 narrow 좌표가 없습니다`);
      }
    }
    for (let k = 1; k < task.path.length; k++) {
      const [a, b] = [task.path[k - 1], task.path[k]];
      if (!this.edges.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) {
        throw new Error(`그래프 태스크 "${task.label}" 경로 ${a} → ${b} 에 연결선이 없습니다`);
      }
    }
    this.tasks.push(task);
  }

  build(): Graph {
    return { nodes: this.nodes, edges: this.edges, tasks: this.tasks };
  }
}

/** n개를 [from, to] 구간에 고르게 놓는다. */
const spread = (i: number, n: number, from: number, to: number): number =>
  n <= 1 ? (from + to) / 2 : from + ((to - from) * i) / (n - 1);

const clip = (s: string, n: number): string => ([...s].length > n ? `${[...s].slice(0, n - 1).join('')}…` : s);

/** 첫 화면: 에이전트 하나가 이 사이트의 자료를 읽는 구조 */
export function homeGraph(profile: Profile, posts: Post[]): Graph {
  const g = new Builder();
  const ask = g.node({
    label: '요청', core: true, wide: [0.04, 0.3], narrow: [0.5, 0.02],
    note: '사람이 던진 질문입니다. 답도 여기로 돌아옵니다.',
  });
  const plan = g.node({
    label: '계획', core: true, wide: [0.26, 0.42], narrow: [0.5, 0.2],
    note: '질문을 할 일로 쪼개고, 다음에 어떤 도구를 부를지 정합니다.',
  });
  const memory = g.node({
    label: '기억', core: true, wide: [0.16, 0.82], narrow: [0.12, 0.24],
    note: '확인된 결과를 남겨서 다음 계획이 같은 일을 반복하지 않게 합니다.',
  });
  const verify = g.node({
    label: '검증', core: true, wide: [0.42, 0.88], narrow: [0.88, 0.24],
    note: '도구가 가져온 결과가 질문에 맞는지 따로 확인합니다. 틀리면 다시 계획으로 돌려보냅니다.',
  });
  const tool = (label: string, y: number, nx: number, note: string) =>
    g.node({ label, core: true, wide: [0.54, y], narrow: [nx, 0.47], note });
  const readProjects = tool('read_projects', 0.14, 0.2, '프로젝트 목록을 읽는 도구입니다. 이 사이트에서는 /api/profile.json 입니다.');
  const readPosts = tool('read_posts', 0.42, 0.52, '글을 읽는 도구입니다. 이 사이트에서는 /api/posts.json 과 글마다 있는 .md 파일입니다.');
  const readSkills = tool('read_skills', 0.66, 0.84, '할 줄 아는 것과 그 근거를 읽는 도구입니다.');
  g.link([ask, plan], [plan, readProjects], [plan, readPosts], [plan, readSkills]);
  g.link([readProjects, verify], [readPosts, verify], [readSkills, verify]);
  g.link([verify, memory], [memory, plan]);

  const projects = profile.projects.filter((p) => p.featured);
  const latest = posts.slice(0, 3);
  const skills = profile.skills.slice(0, 4);
  const total = projects.length + latest.length + skills.length;
  let row = 0;
  // 라벨이 한 줄로 서면 답답해서 좌우로 조금씩 어긋나게 놓는다.
  const place = (narrowShown: boolean, nx: number, ny: number): Pick<GraphNode, 'wide' | 'narrow'> => {
    const wide: [number, number] = [row % 2 ? 0.93 : 0.8, spread(row, total, 0.02, 0.98)];
    row += 1;
    return narrowShown ? { wide, narrow: [nx, ny] } : { wide };
  };
  const projectNodes = projects.map((p, i) => {
    const n = g.node({ label: p.name, core: false, href: `/#project-${p.id}`, ...place(i < 2, 0.16, 0.72 + i * 0.2) });
    g.link([readProjects, n]);
    return n;
  });
  const postNodes = latest.map((p, i) => {
    const n = g.node({ label: clip(p.data.title, 14), core: false, href: `/posts/${p.id}/`, ...place(i < 1, 0.52, 0.82) });
    g.link([readPosts, n]);
    return n;
  });
  const skillNodes = skills.map((s, i) => {
    const n = g.node({ label: s.name, core: false, href: '/#skills', ...place(i < 2, 0.84, 0.72 + i * 0.2) });
    g.link([readSkills, n]);
    return n;
  });

  const loop = (tool: number, found: number) => [ask, plan, tool, found, tool, verify, memory, plan, ask];
  const [project, projectNode] = [projects[0], projectNodes[0]];
  if (project && projectNode !== undefined) {
    g.task({
      label: '대표 작업 하나만 보여줘',
      path: loop(readProjects, projectNode),
      steps: [
        { at: 2, who: '계획', text: '프로젝트 목록부터 읽는다.' },
        { at: 4, who: 'read_projects', text: `공개 프로젝트 ${profile.projects.length}개 중 하나를 고른다: ${project.name}` },
        { at: 6, who: '검증', text: '설명과 링크가 있는지 확인한다.' },
        { at: 7, who: '기억', text: '고른 이유를 남긴다.' },
        { at: 9, who: '답', text: project.summary, link: { href: `/#project-${project.id}`, label: `${project.name} 보기` } },
      ],
    });
  }
  const [post, postNode] = [latest[0], postNodes[0]];
  if (post && postNode !== undefined) {
    g.task({
      label: '요즘 무슨 글을 써?',
      path: loop(readPosts, postNode),
      steps: [
        { at: 2, who: '계획', text: '글 목록을 날짜순으로 읽는다.' },
        { at: 4, who: 'read_posts', text: `글 ${posts.length}개 중 가장 최근 것을 연다.` },
        { at: 6, who: '검증', text: '초안이 아닌지, 날짜가 맞는지 확인한다.' },
        { at: 7, who: '기억', text: '읽은 글을 표시해 둔다.' },
        { at: 9, who: '답', text: post.data.description, link: { href: `/posts/${post.id}/`, label: '이 글 읽기' } },
      ],
    });
  }
  const [skill, skillNode] = [skills[0], skillNodes[0]];
  if (skill && skillNode !== undefined) {
    g.task({
      label: '뭘 할 줄 알아?',
      path: loop(readSkills, skillNode),
      steps: [
        { at: 2, who: '계획', text: '기술 목록과 근거를 같이 읽는다.' },
        { at: 4, who: 'read_skills', text: `${profile.skills.length}개 항목 중 ${skill.name}부터 본다.` },
        { at: 6, who: '검증', text: '근거가 되는 저장소가 연결돼 있는지 확인한다.' },
        { at: 7, who: '기억', text: '근거가 있는 항목만 남긴다.' },
        { at: 9, who: '답', text: skill.note, link: { href: '/#skills', label: '전체 기술 보기' } },
      ],
    });
  }
  return g.build();
}

/** /agents: 방문자의 에이전트가 이 사이트를 읽는 순서 */
export function visitorGraph(posts: Post[]): Graph {
  const g = new Builder();
  const you = g.node({
    label: '당신', core: true, wide: [0.04, 0.5], narrow: [0.5, 0.02],
    note: '질문은 당신이 합니다. 이 사이트는 질문을 받지도, 저장하지도 않습니다.',
  });
  const agent = g.node({
    label: '당신의 에이전트', core: true, wide: [0.3, 0.5], narrow: [0.5, 0.26],
    note: 'Claude Code처럼 당신 컴퓨터에서 도는 에이전트입니다. 이 사이트는 읽히기만 합니다.',
  });
  const llms = g.node({
    label: '/llms.txt', core: true, wide: [0.6, 0.12], narrow: [0.18, 0.55],
    note: '사이트의 차례입니다. 여기만 읽으면 나머지 주소를 알 수 있습니다.',
  });
  const profileJson = g.node({
    label: '/api/profile.json', core: true, wide: [0.64, 0.88], narrow: [0.78, 0.55],
    note: '프로필, 기술, 프로젝트가 들어 있는 JSON입니다.',
  });
  const postsJson = g.node({
    label: '/api/posts.json', core: true, wide: [0.62, 0.5], narrow: [0.5, 0.74],
    note: '글 목록입니다. 글마다 마크다운 주소가 같이 들어 있습니다.',
  });
  g.link([you, agent], [agent, llms], [agent, profileJson], [agent, postsJson]);
  const shown = posts.slice(0, 4);
  const mirrors = shown.map((p, i) => {
    const node: GraphNode = {
      label: clip(`${p.id}.md`, 22), core: false, href: `/posts/${p.id}.md`,
      wide: [0.92, spread(i, shown.length, 0.14, 0.76)],
    };
    if (i < 1) node.narrow = [0.5, 0.95];
    const n = g.node(node);
    g.link([postsJson, n]);
    return n;
  });
  const [post, mirror] = [shown[0], mirrors[0]];
  if (post && mirror !== undefined) {
    g.task({
      label: '최근 글 요약하기',
      path: [you, agent, llms, agent, postsJson, mirror, postsJson, agent, you],
      steps: [
        { at: 2, who: '에이전트', text: '질문을 받고, 먼저 차례를 찾는다.' },
        { at: 3, who: 'GET /llms.txt', text: '어떤 주소에 무엇이 있는지 읽는다.' },
        { at: 5, who: 'GET /api/posts.json', text: `글 ${posts.length}개의 제목과 날짜를 본다.` },
        { at: 6, who: `GET /posts/${post.id}.md`, text: 'HTML이 아니라 마크다운 원문을 읽는다.' },
        { at: 9, who: '답', text: '읽은 내용으로 당신 컴퓨터에서 요약을 만든다.' },
      ],
    });
  }
  g.task({
    label: '프로젝트 훑어보기',
    path: [you, agent, llms, agent, profileJson, agent, you],
    steps: [
      { at: 2, who: '에이전트', text: '질문을 받고, 먼저 차례를 찾는다.' },
      { at: 3, who: 'GET /llms.txt', text: '프로필이 JSON으로 있다는 걸 확인한다.' },
      { at: 5, who: 'GET /api/profile.json', text: '프로젝트와 기술, 저장소 주소를 한 번에 읽는다.' },
      { at: 7, who: '답', text: '관심 있는 기준에 맞춰 정리한다.' },
    ],
  });
  return g.build();
}

export function toPayload(graph: Graph): GraphPayload {
  return {
    core: graph.nodes.map((n) => Number(n.core)),
    wide: graph.nodes.flatMap((n) => n.wide),
    narrow: graph.nodes.flatMap((n) => n.narrow ?? [null, null]),
    edges: graph.edges.flat(),
    tasks: graph.tasks.map((t) => ({ path: t.path, at: t.steps.map((s) => s.at) })),
  };
}
