export interface GraphNode {
  label: string;
  /** 에이전트 자체를 이루는 노드(계획, 도구, 검증, 기억)인지, 읽을 자료인지 */
  core: boolean;
  /** 넓은 화면에서의 자리 (0..1) */
  wide: [number, number];
  /** 좁은 화면에서의 자리. 없으면 좁은 화면에서 뺀다. 태스크 경로에 있는 노드는 반드시 있어야 한다. */
  narrow?: [number, number];
  /** 자료 노드가 가리키는 곳 */
  href?: string;
  /** 링크가 없는 노드를 눌렀을 때 보여줄 설명 */
  note?: string;
}

export interface TaskStep {
  /** 메시지가 몇 번째 노드에 도착했을 때 켜지는지 (1부터) */
  at: number;
  who: string;
  text: string;
  link?: { href: string; label: string };
}

export interface GraphTask {
  label: string;
  path: number[];
  steps: TaskStep[];
}

export interface Graph {
  nodes: GraphNode[];
  edges: [number, number][];
  tasks: GraphTask[];
}

/** 브라우저로 넘기는 최소한의 데이터. 글자는 이미 HTML에 있으므로 뺀다. */
export interface GraphPayload {
  core: number[];
  wide: number[];
  narrow: (number | null)[];
  edges: number[];
  tasks: { path: number[]; at: number[] }[];
}

/** Rust 엔진과 TypeScript 대체 구현이 함께 지키는 약속 */
export interface GraphEngine {
  set_colors(rgb: Float32Array): void;
  layout(w: number, h: number, rx: number, ry: number, rw: number, rh: number, spacing: number): void;
  set_label(i: number, halfWidth: number, height: number): void;
  frame(dt: number): boolean;
  settle(): void;
  draw(): void;
  positions(out: Float32Array): void;
  hit(x: number, y: number): number;
  pointer_move(x: number, y: number): void;
  pointer_leave(): void;
  grab(i: number): void;
  release(): void;
  set_focus(i: number): void;
  run(path: Uint16Array): boolean;
  reached(): number;
  filing_count(): number;
  restore(): void;
  free(): void;
}
