/**
 * Shiki는 색을 style 속성으로 넣는데, 우리 CSP는 인라인 스타일을 막는다.
 * 색 대신 CSS 변수 테마를 쓰고, 변수 이름을 클래스로 바꿔서 내보낸다.
 */
import { createCssVariablesTheme, type ShikiTransformer } from 'shiki';

export const codeTheme = createCssVariablesTheme({ name: 'site', variablePrefix: '--code-', fontStyle: false });

/** "{1,3-5}" → 1, 3, 4, 5 */
export function parseLines(meta: string): Set<number> {
  const out = new Set<number>();
  for (const part of /\{([\d,\s-]+)\}/.exec(meta)?.[1]?.split(',') ?? []) {
    const [from, to = from] = part.split('-').map(Number);
    if (!from || !to) continue;
    for (let n = from; n <= Math.min(to, from + 500); n++) out.add(n);
  }
  return out;
}

export const classTransformer: ShikiTransformer = {
  name: 'site:classes',
  span(node) {
    const token = /--code-token-([a-z-]+)/.exec(String(node.properties['style'] ?? ''))?.[1];
    delete node.properties['style'];
    if (token) node.properties['class'] = `t-${token}`;
  },
  line(node, n) {
    const meta = this.options.meta?.__raw ?? '';
    if (parseLines(meta).has(n)) this.addClassToHast(node, 'marked');
  },
  pre(node) {
    delete node.properties['style'];
    const meta = this.options.meta?.__raw ?? '';
    const title = /title="([^"]+)"/.exec(meta)?.[1];
    if (title) node.properties['data-title'] = title;
    if (parseLines(meta).size) this.addClassToHast(node, 'has-marks');
  },
};
