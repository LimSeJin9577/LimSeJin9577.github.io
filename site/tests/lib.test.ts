import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseLines } from '../src/lib/code.ts';
import { layoutFlow } from '../src/lib/flow.ts';
import { hardenLab } from '../src/lib/labs.ts';
import { toPlainMarkdown } from '../src/lib/markdown.ts';
import { parseProfile } from '../src/lib/profile-schema.ts';
import { Simulation } from '../src/scripts/graph/fallback.ts';

const yaml = readFileSync(new URL('../src/data/profile.yaml', import.meta.url), 'utf8');

test('프로필: 초안은 결과에서 빠진다', () => {
  const p = parseProfile(yaml);
  assert.ok(p.projects.length > 0);
  assert.doesNotMatch(JSON.stringify(p), /TODO/);
});

test('프로필: 잘못된 입력은 어디가 틀렸는지 말해준다', () => {
  const cases: [string, string, RegExp][] = [
    ['draft: true', 'draft: false', /TODO/],
    ['affiliation:', 'afiliation:', /afiliation/],
    ['https://github.com/42brick', 'javascript:alert(1)//', /projects\.0\.url/],
    ['evidence: [mokomobot]', 'evidence: [nope]', /nope/],
    ['location: 판교', 'location: me@example.com', /이메일/],
    ['location: 판교', 'location: 010-1234-5678', /전화번호/],
    ['name: 임세진', 'name: [', /YAML/],
  ];
  for (const [from, to, message] of cases) {
    assert.ok(yaml.includes(from), from);
    assert.throws(() => parseProfile(yaml.replaceAll(from, to)), message, to);
  }
});

test('마크다운: 컴포넌트는 글로 바뀌고 코드 블록은 그대로다', () => {
  const md = toPlainMarkdown(
    [
      '<Scrolly caption="그림 설명" nodes={[]} edges={[]}>',
      '  <Step title="첫 단계" focus="a">',
      '    본문입니다.',
      '  </Step>',
      '</Scrolly>',
      '',
      '<Callout title="참고">',
      '안쪽 글',
      '</Callout>',
      '',
      '<Lab id="filings" />',
      '',
      '```tsx',
      '<Step title="그대로" />',
      '```',
    ].join('\n'),
  );
  assert.match(md, /그림: 그림 설명/);
  assert.match(md, /\*\*첫 단계\*\*\n\n본문입니다\./);
  assert.match(md, /> \*\*참고\*\*\n>\n> 안쪽 글/);
  assert.match(md, /labs\/#filings/);
  assert.match(md, /```tsx\n<Step title="그대로" \/>\n```/);
  assert.doesNotMatch(md, /<Scrolly|<Callout|focus=/);
});

test('랩: CSP가 문서의 첫 스크립트보다 앞에 온다', () => {
  for (const html of ['<!DOCTYPE html><html><head><script></script></head></html>', '<script></script>', '']) {
    const out = hardenLab(html);
    assert.match(out, /^<!doctype html>/i);
    assert.ok(out.indexOf('Content-Security-Policy') > 0);
    const script = out.indexOf('<script>');
    assert.ok(script === -1 || out.indexOf('Content-Security-Policy') < script);
  }
});

test('코드 강조: 줄 번호를 읽는다', () => {
  assert.deepEqual([...parseLines('title="a.ts" {1,3-5}')], [1, 3, 4, 5]);
  assert.deepEqual([...parseLines('{0,x,-}')], []);
});

test('그림: 없는 노드를 이으면 빌드가 멈춘다', () => {
  const nodes = [{ id: 'a', label: 'A', x: 0, y: 0 }];
  assert.throws(() => layoutFlow(nodes, [['a', 'b']]), /"a", "b"/);
});

test('Canvas 대체 구현: 모든 단계를 지나고 스스로 멈춘다', () => {
  const sim = new Simulation(
    Uint8Array.of(1, 1, 0),
    Float32Array.of(0.1, 0.5, 0.5, 0.5, 0.9, 0.5),
    Uint16Array.of(0, 1, 1, 2),
  );
  sim.layout(600, 400, 50, 50, 500, 300, 24);
  assert.equal(sim.run(Uint16Array.of(0, 9)), false);
  assert.equal(sim.run(Uint16Array.of(0, 1, 2)), true);
  let frames = 0;
  while (sim.advance(1 / 60) && frames < 5000) frames += 1;
  assert.equal(sim.reached(), 3);
  assert.ok(frames < 5000, '멈추지 않음');
});
