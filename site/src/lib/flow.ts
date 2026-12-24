/** 그림 컴포넌트(<Flow>, <Scrolly>)의 좌표 계산. 빌드할 때 한 번 돌고, 브라우저로는 SVG만 나간다. */
export interface FlowNode {
  id: string;
  label: string;
  /** 칸 번호. 왼쪽 위가 0, 0 이다. 가로는 3칸까지가 휴대폰에서 읽기 좋다. */
  x: number;
  y: number;
}
export type FlowEdge = [from: string, to: string];

const COL = 170;
const ROW = 104;
const BOX_H = 46;

const textWidth = (s: string): number =>
  [...s].reduce((w, c) => w + (/[\u1100-\uffff]/.test(c) ? 16 : 9.2), 0);

export function layoutFlow(nodes: FlowNode[], edges: FlowEdge[]) {
  if (!nodes.length) throw new Error('<Flow>에는 nodes가 하나 이상 필요합니다');
  const boxes = nodes.map((n) => {
    const w = Math.max(84, Math.round(textWidth(n.label) + 32));
    return { ...n, cx: COL * (n.x + 0.5), cy: ROW * (n.y + 0.5), w, h: BOX_H };
  });
  const byId = new Map(boxes.map((b) => [b.id, b]));
  const paths = edges.map(([from, to]) => {
    const [a, b] = [byId.get(from), byId.get(to)];
    if (!a || !b) throw new Error(`<Flow> edges의 ["${from}", "${to}"] 에 해당하는 node가 없습니다`);
    const [dx, dy] = [b.cx - a.cx, b.cy - a.cy];
    const len = Math.hypot(dx, dy) || 1;
    // 왕복하는 선은 겹치지 않게 진행 방향의 옆으로 비켜 그린다.
    const twoWay = edges.some(([f, t]) => f === to && t === from);
    const side = twoWay ? 9 : 0;
    const [ox, oy] = [(-dy / len) * side, (dx / len) * side];
    const exit = (box: typeof a, gap: number) =>
      Math.min(
        dx === 0 ? Infinity : (box.w / 2 + gap) / (Math.abs(dx) / len),
        dy === 0 ? Infinity : (box.h / 2 + gap) / (Math.abs(dy) / len),
      );
    const [s, e] = [exit(a, 3), len - exit(b, 9)];
    const at = (d: number) => `${(a.cx + (dx / len) * d + ox).toFixed(1)} ${(a.cy + (dy / len) * d + oy).toFixed(1)}`;
    return { id: `${from}>${to}`, from, to, d: `M${at(s)}L${at(Math.max(e, s + 1))}` };
  });
  const left = Math.min(...boxes.map((b) => b.cx - b.w / 2)) - 6;
  const right = Math.max(...boxes.map((b) => b.cx + b.w / 2)) + 6;
  const top = Math.min(...boxes.map((b) => b.cy - b.h / 2)) - 6;
  const bottom = Math.max(...boxes.map((b) => b.cy + b.h / 2)) + 6;
  return { boxes, paths, viewBox: `${left} ${top} ${right - left} ${bottom - top}`, width: Math.round(right - left) };
}
