/**
 * 같은 시뮬레이션의 Rust(WASM) 판과 TypeScript 판을 같은 조건에서 잰다. 그리기는 빼고 계산만 잰다.
 * 실행: npm run bench
 */
import { createRequire } from 'node:module';
import { cpus } from 'node:os';
import { Simulation } from '../src/scripts/graph/fallback.ts';

const { BenchSim } = createRequire(import.meta.url)('../src/generated/engine-bench/engine.js');

const N = 20;
const core = Uint8Array.from({ length: N }, (_, i) => Number(i < 8));
const anchors = Float32Array.from({ length: N * 2 }, (_, i) => ((i * 7919) % 97) / 97);
const edges = Uint16Array.from({ length: (N - 1) * 2 }, (_, i) => (i % 2 ? (i + 1) / 2 : 0));
const path = Uint16Array.from({ length: 400 }, (_, i) => (i % 2 ? 1 + (i % (N - 1)) : 0));

interface Steppable { run(p: Uint16Array): boolean; step(): void; filing_count(): number }

function measure(sim: Steppable): { median: number; p95: number } {
  sim.run(path);
  for (let i = 0; i < 600; i++) sim.step();
  const samples: number[] = [];
  for (let i = 0; i < 3000; i++) {
    const t = performance.now();
    sim.step();
    samples.push(performance.now() - t);
  }
  samples.sort((a, b) => a - b);
  return { median: samples[1500]!, p95: samples[2850]! };
}

console.log(`${cpus()[0]?.model}, Node ${process.version}`);
for (const [w, h, spacing] of [[900, 700, 15], [1440, 900, 13], [1920, 1080, 12]] as const) {
  const rust = new BenchSim(core, anchors, edges);
  rust.layout(w, h, spacing);
  const ts = new Simulation(core, anchors, edges);
  ts.layout(w, h, 0, 0, w, h, spacing);
  // 번갈아 재서 한쪽만 유리한 순간을 줄인다.
  const [r1, t1, r2, t2] = [measure(rust), measure(ts), measure(rust), measure(ts)];
  const fmt = (a: typeof r1, b: typeof r1) => `중앙값 ${Math.min(a.median, b.median).toFixed(3)} ms, p95 ${Math.min(a.p95, b.p95).toFixed(3)} ms`;
  console.log(`쇳가루 ${rust.filing_count()} / ${ts.filing_count()}개  Rust: ${fmt(r1, r2)}  TS: ${fmt(t1, t2)}`);
}
