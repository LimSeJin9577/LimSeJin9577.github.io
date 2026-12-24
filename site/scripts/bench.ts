/**
 * 같은 시뮬레이션의 Rust(WASM) 판과 TypeScript 판을 같은 조건에서 잰다. 그리기는 빼고 계산만 잰다.
 * 실행: npm run bench
 */
import { createRequire } from 'node:module';
import { cpus } from 'node:os';
import { Room } from '../src/scripts/window/fallback.ts';

const { BenchRoom } = createRequire(import.meta.url)('../src/generated/engine-bench/engine.js');

interface Steppable { breeze(strength: number): void; step(): void }

/** 바람이 부는 동안의 걸음만 잰다. 가만히 있을 때는 어차피 아무것도 하지 않는다. */
function measure(room: Steppable): { median: number; p95: number } {
  const samples: number[] = [];
  for (let i = 0; i < 4000; i++) {
    if (i % 300 === 0) room.breeze(1);
    const t = performance.now();
    room.step();
    if (i >= 1000) samples.push(performance.now() - t);
  }
  samples.sort((a, b) => a - b);
  return { median: samples[1500]!, p95: samples[2850]! };
}

console.log(`${cpus()[0]?.model}, Node ${process.version}, 격자 96x40, 먼지 90개, 3,000걸음씩`);
const rust = new BenchRoom();
const ts = new Room();
// 번갈아 재서 한쪽만 유리한 순간을 줄인다.
for (let round = 0; round < 5; round++) {
  const [r, t] = [measure(rust), measure(ts)];
  const fmt = (m: typeof r) => `중앙값 ${(m.median * 1000).toFixed(1)} µs, p95 ${(m.p95 * 1000).toFixed(1)} µs`;
  console.log(`Rust: ${fmt(r)}   TypeScript: ${fmt(t)}   (${(t.median / r.median).toFixed(2)}배)`);
}
