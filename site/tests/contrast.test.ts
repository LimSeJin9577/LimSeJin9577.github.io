/** 글자색과 바탕색의 대비를 CSS에서 직접 읽어 계산한다. AA 기준(4.5:1) 아래로 내려가면 실패한다. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const css = readFileSync(new URL('../src/styles/global.css', import.meta.url), 'utf8');

function pair(source: string | undefined, what: string): [string, string] {
  const m = /light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\)/.exec(source ?? '');
  assert.ok(m, `${what} 색을 찾지 못했습니다`);
  return [m[1]!, m[2]!];
}
const variable = (name: string) => pair(new RegExp(`--${name}: ([^;]+);`).exec(css)?.[1], name);
const rule = (selector: string) => pair(css.split(`${selector} {`)[1]?.split('}')[0], selector);

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

const glow = pair(/radial-gradient\([^,]+, ([^)]+\))/.exec(css)?.[1], '벽의 빛');
const grounds: [string, [string, string]][] = [
  ['paper', variable('paper')],
  ['벽의 빛', glow],
  ['raised', variable('raised')],
  ['callout', rule('.callout')],
];
const texts = ['ink', 'muted', 'brass'].map((n) => [n, variable(n)] as const);
const code = ['.t-keyword, .t-punctuation', '.t-string, .t-string-expression', '.t-constant', '.t-function'];

const checks: [string, [string, string], [string, string]][] = [
  ...grounds.flatMap(([g, bg]) => texts.map(([t, fg]): [string, [string, string], [string, string]] => [`${t} / ${g}`, fg, bg])),
  ...code.map((c): [string, [string, string], [string, string]] => [`${c.split(',')[0]} / raised`, rule(c), variable('raised')]),
  ...['sage', 'wine', 'walnut', 'sand'].map((c): [string, [string, string], [string, string]] => [
    `책 제목 / ${c}`, ['#f7efdf', '#f7efdf'], rule(`.book.${c}`),
  ]),
];

for (const [name, fg, bg] of checks) {
  test(`대비 ${name}`, (t) => {
    const [day, evening] = [ratio(fg[0], bg[0]), ratio(fg[1], bg[1])];
    t.diagnostic(`낮 ${day.toFixed(2)}, 저녁 ${evening.toFixed(2)}`);
    assert.ok(day >= 4.5 && evening >= 4.5, `낮 ${day.toFixed(2)}, 저녁 ${evening.toFixed(2)}`);
  });
}
