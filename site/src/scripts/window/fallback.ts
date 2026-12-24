/**
 * WASM이나 WebGL2가 없을 때 쓰는 Canvas 2D 구현.
 * 계산은 engine/src/sim.rs 를 그대로 옮겼다. 한쪽을 고치면 다른 쪽도 고쳐야 한다.
 */
import type { WindowEngine } from './engine';

const COLS = 96;
const ROWS = 40;
const MOTES = 90;
const STEP = 1 / 60;
const GUST_SECONDS = 11;
const STILL = 0.0012;

interface Mote { u: number; w: number; size: number; phase: number; pace: number }

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const smoothstep = (v: number) => {
  const t = clamp(v, 0, 1);
  return t * t * (3 - 2 * t);
};
const scatter = (i: number, salt: number) => ((i + 1) * salt) % 1;
const wrap = (v: number) => ((v % 1) + 1) % 1;

export class Room {
  protected h = new Float32Array(COLS * ROWS);
  protected motes: Mote[] = Array.from({ length: MOTES }, (_, i) => ({
    u: scatter(i, 0.618034),
    w: scatter(i, 0.754878),
    size: 1.6 + 4.2 * scatter(i, 0.56984) ** 3,
    phase: scatter(i, 0.414214) * Math.PI * 2,
    pace: 0.6 + 0.8 * scatter(i, 0.732051),
  }));
  protected time = 0;
  protected air = 0;
  private v = new Float32Array(COLS * ROWS);
  private gust = 0;
  private strength = 0;
  private accumulator = 0;
  private motion = 0;

  breeze(strength: number): void {
    if (!Number.isFinite(strength)) return;
    this.strength = clamp(strength, 0, 1);
    this.gust = this.gust > 0 ? Math.max(this.gust, GUST_SECONDS / 2) : GUST_SECONDS;
    this.motion = 1;
  }

  hush(): void {
    this.gust = 0;
  }

  brush(u: number, w: number, du: number, dw: number): void {
    const push = clamp(du * 9 + dw * 2, -0.9, 0.9);
    if (!Number.isFinite(u + w + push) || Math.abs(push) < 1e-4) return;
    for (let r = 0; r < ROWS; r++) {
      const y = r / (ROWS - 1);
      for (let c = 0; c < COLS; c++) {
        const d2 = (c / (COLS - 1) - u) ** 2 + ((y - w) * 0.7) ** 2;
        this.v[r * COLS + c]! += push * Math.exp(-d2 / 0.012) * y;
      }
    }
    this.air = Math.min(this.air + Math.abs(push) * 0.25, 1);
    this.motion = 1;
  }

  active(): boolean {
    return this.gust > 0 || this.motion > STILL;
  }

  advance(dt: number): boolean {
    this.accumulator += Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
    let steps = 0;
    while (this.accumulator >= STEP && steps < 4) {
      this.accumulator -= STEP;
      this.step();
      steps += 1;
    }
    if (steps === 4) this.accumulator = 0;
    return this.active();
  }

  step(): void {
    this.time += STEP;
    this.gust = Math.max(this.gust - STEP, 0);
    const wind = this.gust > 0
      ? smoothstep((GUST_SECONDS - this.gust) / 3.5) * smoothstep(this.gust / 5) * this.strength
      : 0;
    this.air += (wind - this.air) * (wind > this.air ? 0.02 : 0.012);
    const cloth = this.moveCloth(wind);
    for (const m of this.motes) {
      const sway = Math.sin(this.time * 0.31 * m.pace + m.phase);
      const bob = Math.cos(this.time * 0.23 * m.pace + m.phase * 1.7);
      m.u = wrap(m.u + (0.01 + 0.014 * sway) * m.pace * this.air * STEP * 2.2);
      m.w = wrap(m.w + (-0.006 + 0.012 * bob) * m.pace * this.air * STEP * 2.2);
    }
    this.motion = Math.max(cloth, this.air * 0.12);
  }

  private moveCloth(wind: number): number {
    const { h, v, time: t } = this;
    for (let r = 1; r < ROWS; r++) {
      const y = r / (ROWS - 1);
      const lift = wind * y * (0.35 + 0.65 * y);
      for (let c = 0; c < COLS; c++) {
        const i = r * COLS + c;
        const here = h[i]!;
        const left = c > 0 ? h[i - 1]! : here;
        const right = c + 1 < COLS ? h[i + 1]! : here;
        const down = r + 1 < ROWS ? h[i + COLS]! : here;
        const bend = left + right + h[i - COLS]! + down - 4 * here;
        let push = 0;
        if (lift > 0) {
          const x = c / (COLS - 1);
          push = lift * (0.55 + 0.75 * Math.sin(5.2 * x - 0.95 * t + 1.1 * y) + 0.3 * Math.sin(11.7 * x - 1.55 * t - 0.8 * y));
        }
        v[i]! += (bend * 150 - here * 3.4 + push * 1.5) * STEP;
      }
    }
    let motion = 0;
    for (let i = 0; i < h.length; i++) {
      v[i]! *= 0.972;
      h[i]! += v[i]! * STEP;
      motion = Math.max(motion, Math.abs(v[i]!), Math.abs(h[i]!) * 0.4);
    }
    return motion;
  }
}

/** 커튼을 세로 띠로 나눠 그린다. 픽셀 셰이더보다 거칠지만 같은 주름, 같은 흔들림이다. */
const STRIPS = 150;
const LEVELS = 10;

export class CanvasEngine extends Room implements WindowEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private motesOnly: boolean;
  private colors = new Float32Array(21);
  private size = { w: 1, h: 1 };

  constructor(canvas: HTMLCanvasElement, motesOnly: boolean) {
    super();
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.canvas = canvas;
    this.ctx = ctx;
    this.motesOnly = motesOnly;
  }

  set_colors(rgb: Float32Array): void { this.colors.set(rgb); }
  layout(w: number, h: number): void { this.size = { w: Math.max(w, 1), h: Math.max(h, 1) }; }
  restore(): void { this.draw(); }
  free(): void {}

  frame(dt: number): boolean {
    const active = this.advance(dt);
    this.draw();
    return active;
  }

  /** 색 a에서 b로 t만큼 섞는다. */
  private mix(a: number, b: number, t: number, alpha = 1): string {
    const c = [0, 1, 2].map((k) => {
      const [x, y] = [this.colors[a * 3 + k]!, this.colors[b * 3 + k]!];
      return Math.round((x + (y - x) * t) * 255);
    });
    return `rgba(${c.join()},${alpha.toFixed(3)})`;
  }

  draw(): void {
    const { ctx, canvas, size: { w, h } } = this;
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!this.motesOnly) {
      this.drawGarden();
      this.drawCurtain();
    }
    if (this.air < 0.004) return;
    for (const m of this.motes) {
      const edge = smoothstep(Math.min(m.u, 1 - m.u) * 12) * smoothstep(Math.min(m.w, 1 - m.w) * 9);
      const light = (0.55 + 0.45 * Math.sin(this.time * 0.6 * m.pace + m.phase * 3)) * edge * this.air * 0.55;
      ctx.fillStyle = this.mix(6, 6, 0, light);
      ctx.beginPath();
      ctx.arc(m.u * w, m.w * h, m.size * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawGarden(): void {
    const { ctx, size: { w, h } } = this;
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, this.mix(0, 0, 0));
    sky.addColorStop(0.75, this.mix(1, 1, 0));
    sky.addColorStop(1, this.mix(1, 2, 0.75));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = this.mix(3, 3, 0);
    for (const x of [0.185, 0.5, 0.815]) ctx.fillRect(w * x - 3, 0, 6, h);
    for (const y of [0.36, 0.69]) ctx.fillRect(0, h * y - 3, w, 6);
  }

  private drawCurtain(): void {
    const { ctx, h: cloth, size: { w, h } } = this;
    const at = (q: number, level: number) => {
      const r = Math.round((level / LEVELS) * (ROWS - 1));
      return cloth[r * COLS + Math.round(clamp(q, 0, 1) * (COLS - 1))]!;
    };
    for (let i = 0; i < STRIPS; i++) {
      const q = i / STRIPS;
      const wander = 0.01 * Math.sin(q * 21 + 0.6) + 0.006 * Math.sin(q * 47 + 2);
      const phase = (q + wander) * 62;
      const relief = 0.76 * (0.5 + 0.5 * Math.cos(phase)) + 0.24 * (0.5 + 0.5 * Math.cos(phase * 2.7 + 1.3));
      const spread = (level: number) => {
        const y = level / LEVELS;
        // 엔진과 같은 비율로 아래가 살짝 넓어지는 천의 폭
        const width = 0.71 - 0.035 * Math.sin(y * 2.7 + 0.4) + 0.045 * y;
        return (x: number) => (x * width + at(x * width, level) * 0.13) * w;
      };
      ctx.beginPath();
      for (let k = 0; k <= LEVELS; k++) ctx.lineTo(spread(k)(q) - 0.5, (k / LEVELS) * h * 0.982);
      for (let k = LEVELS; k >= 0; k--) ctx.lineTo(spread(k)(q + 1 / STRIPS) + 0.5, (k / LEVELS) * h * 0.982);
      ctx.fillStyle = this.mix(5, 4, clamp(0.16 + 0.8 * relief, 0, 1), 0.94);
      ctx.fill();
    }
  }
}
