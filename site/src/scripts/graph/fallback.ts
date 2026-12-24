/**
 * WASM이나 WebGL2가 없을 때 쓰는 Canvas 2D 구현.
 * 계산은 engine/src/sim.rs 를 그대로 옮겼다. 한쪽을 고치면 다른 쪽도 고쳐야 한다.
 */
import type { GraphEngine } from './types';

const STEP = 1 / 60;
const HOP_SECONDS = 0.55;
const FADE = 110;
const EDGE_FADE = 70;
const FILING_LENGTH = 9;
const F = 7; // x, y, dx, dy, mag, heat, fade

interface Node {
  x: number; y: number; vx: number; vy: number;
  ax: number; ay: number; radius: number; core: boolean; charge: number;
  heat: number; floor: number; halfW: number; labelH: number;
}
interface Edge { a: number; b: number; rx: number; ry: number; heat: number; lit: boolean }

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const smoothstep = (v: number) => {
  const t = clamp(v, 0, 1);
  return t * t * (3 - 2 * t);
};
const jitter = (ix: number, iy: number, salt: number) => {
  let h = (Math.imul(ix, 0x9e3779b1) + Math.imul(iy, 0x85ebca77) + Math.imul(salt, 0xc2b2ae3d)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2545f491) >>> 0;
  h ^= h >>> 13;
  return (h & 0xffff) / 65535 - 0.5;
};

export class Simulation {
  protected nodes: Node[];
  protected edges: Edge[] = [];
  protected filings = new Float32Array(0);
  protected w = 1;
  protected h = 1;
  protected focus = -1;
  protected drag = -1;
  private region = { x: 0, y: 0, w: 1, h: 1 };
  private pointer: { x: number; y: number } | null = null;
  private pointerForce = 0;
  private path: number[] = [];
  private arrived = 0;
  private t = 0;
  private accumulator = 0;
  private motion = 1;
  private placed = false;

  constructor(core: Uint8Array, anchors: Float32Array, edges: Uint16Array) {
    this.nodes = Array.from(core, (c, i) => {
      const radius = c ? 11 : 5.5;
      return {
        x: 0, y: 0, vx: 0, vy: 0,
        ax: clamp(anchors[i * 2] ?? 0.5, 0, 1), ay: clamp(anchors[i * 2 + 1] ?? 0.5, 0, 1),
        radius, core: c !== 0, charge: (i % 2 ? -1 : 1) * (c ? 1 : 0.45),
        heat: 0, floor: 0, halfW: radius, labelH: 0,
      };
    });
    for (let i = 0; i + 1 < edges.length; i += 2) {
      const [a, b] = [edges[i]!, edges[i + 1]!];
      if (this.nodes[a] && this.nodes[b]) this.edges.push({ a, b, rx: 0, ry: 0, heat: 0, lit: false });
    }
  }

  set_label(i: number, halfWidth: number, height: number): void {
    const n = this.nodes[i];
    if (!n) return;
    n.halfW = Math.max(halfWidth, n.radius);
    n.labelH = Math.max(height, 0);
  }

  layout(w: number, h: number, rx: number, ry: number, rw: number, rh: number, spacing: number): void {
    if (!(w > 0 && h > 0)) return;
    this.w = w;
    this.h = h;
    this.region = { x: rx, y: ry, w: Math.max(rw, 1), h: Math.max(rh, 1) };
    for (const n of this.nodes) {
      if (!this.placed) {
        n.x = this.homeX(n);
        n.y = this.homeY(n);
      }
      n.vx = n.vy = 0;
    }
    for (const e of this.edges) {
      const [a, b] = [this.nodes[e.a]!, this.nodes[e.b]!];
      e.rx = this.homeX(b) - this.homeX(a);
      e.ry = this.homeY(b) - this.homeY(a);
    }
    this.placed = true;
    this.scatter(clamp(spacing, 6, 64));
    this.motion = 1;
  }

  private homeX(n: Node): number { return this.region.x + n.ax * this.region.w; }
  private homeY(n: Node): number { return this.region.y + n.ay * this.region.h; }

  private scatter(spacing: number): void {
    const s = Math.max(spacing, Math.sqrt((this.w * this.h) / 9000));
    const r = this.region;
    const out: number[] = [];
    for (let iy = 0; iy <= Math.floor(this.h / s); iy++) {
      for (let ix = 0; ix <= Math.floor(this.w / s); ix++) {
        const x = (ix + 0.5 + jitter(ix, iy, 1) * 0.7) * s;
        const y = (iy + 0.5 + jitter(ix, iy, 2) * 0.7) * s;
        const ox = Math.max(r.x - x, x - (r.x + r.w), 0);
        const oy = Math.max(r.y - y, y - (r.y + r.h), 0);
        const edge = smoothstep(Math.min(y, this.h - y) / EDGE_FADE);
        const fade = (1 - smoothstep(Math.hypot(ox, oy) / FADE)) * edge;
        if (fade < 0.02) continue;
        const [dx, dy] = [jitter(ix, iy, 3), jitter(ix, iy, 4) + 0.001];
        const l = Math.hypot(dx, dy);
        out.push(x, y, dx / l, dy / l, 0, 0, fade);
      }
    }
    this.filings = Float32Array.from(out.slice(0, 9000 * F));
  }

  hit(x: number, y: number): number {
    let [best, distance] = [-1, Infinity];
    this.nodes.forEach((n, i) => {
      const d = Math.hypot(n.x - x, n.y - y);
      if (d <= Math.max(n.radius + 10, 18) && d < distance) [best, distance] = [i, d];
    });
    return best;
  }

  pointer_move(x: number, y: number): void { this.pointer = { x, y }; this.motion = 1; }
  pointer_leave(): void { this.pointer = null; this.drag = -1; this.motion = 1; }
  grab(i: number): void { this.drag = this.nodes[i] ? i : -1; this.motion = 1; }
  release(): void { this.drag = -1; this.motion = 1; }
  set_focus(i: number): void { this.focus = this.nodes[i] ? i : -1; this.motion = 1; }
  reached(): number { return this.arrived; }
  filing_count(): number { return this.filings.length / F; }

  positions(out: Float32Array): void {
    this.nodes.forEach((n, i) => {
      out[i * 2] = n.x;
      out[i * 2 + 1] = n.y;
    });
  }

  run(path: Uint16Array): boolean {
    const first = this.nodes[path[0] ?? -1];
    if (!first || path.some((i) => !this.nodes[i])) return false;
    for (const n of this.nodes) n.floor = 0;
    for (const e of this.edges) e.lit = false;
    this.path = Array.from(path);
    first.heat = 1;
    first.floor = 0.3;
    this.arrived = 1;
    this.t = 0;
    this.motion = 1;
    return true;
  }

  protected message(): { x: number; y: number } | null {
    const to = this.nodes[this.path[this.arrived] ?? -1];
    const from = this.nodes[this.path[this.arrived - 1] ?? -1];
    if (!to || !from) return null;
    const t = smoothstep(this.t);
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
  }

  private advanceRun(): void {
    if (this.arrived === 0 || this.arrived >= this.path.length) return;
    this.t += STEP / HOP_SECONDS;
    if (this.t < 1) return;
    const [from, to] = [this.path[this.arrived - 1]!, this.path[this.arrived]!];
    this.t = 0;
    this.arrived += 1;
    const n = this.nodes[to]!;
    n.heat = 1;
    n.floor = this.arrived === this.path.length ? 1 : 0.3;
    for (const e of this.edges) {
      if ((e.a === from && e.b === to) || (e.a === to && e.b === from)) {
        e.lit = true;
        e.heat = 1;
      }
    }
  }

  active(): boolean {
    return this.motion > 0.004 || this.drag >= 0 || this.message() !== null;
  }

  advance(dt: number): boolean {
    if (!this.placed) return false;
    this.accumulator += clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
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
    this.advanceRun();
    this.motion = Math.max(this.moveNodes(), this.cool(), this.alignFilings());
  }

  private moveNodes(): number {
    for (const n of this.nodes) {
      const k = n.core ? 34 : 26;
      n.vx += (this.homeX(n) - n.x) * k * STEP;
      n.vy += (this.homeY(n) - n.y) * k * STEP;
    }
    for (const e of this.edges) {
      const [a, b] = [this.nodes[e.a]!, this.nodes[e.b]!];
      const fx = (b.x - a.x - e.rx) * 16 * STEP;
      const fy = (b.y - a.y - e.ry) * 16 * STEP;
      a.vx += fx; a.vy += fy; b.vx -= fx; b.vy -= fy;
    }
    for (let i = 0; i < this.nodes.length; i++) {
      for (let j = i + 1; j < this.nodes.length; j++) this.separate(this.nodes[i]!, this.nodes[j]!);
    }
    const r = this.region;
    let motion = 0;
    this.nodes.forEach((n, i) => {
      if (this.drag === i) {
        if (this.pointer) ({ x: n.x, y: n.y } = this.pointer);
        n.vx = n.vy = 0;
        motion = 1;
      } else {
        n.vx *= 0.86;
        n.vy *= 0.86;
        n.x += n.vx * STEP;
        n.y += n.vy * STEP;
      }
      const hw = Math.min(n.halfW, r.w / 2);
      const top = r.y + n.radius;
      const x = clamp(n.x, r.x + hw, r.x + r.w - hw);
      const y = clamp(n.y, top, Math.max(r.y + r.h - n.radius - n.labelH, top));
      if (x !== n.x) [n.x, n.vx] = [x, 0];
      if (y !== n.y) [n.y, n.vy] = [y, 0];
      motion = Math.max(motion, (Math.abs(n.vx) + Math.abs(n.vy)) / 400);
    });
    return motion;
  }

  private separate(a: Node, b: Node): void {
    const ox = a.halfW + b.halfW + 10 - Math.abs(b.x - a.x);
    if (ox <= 0) return;
    const [upper, lower] = a.y <= b.y ? [a, b] : [b, a];
    const oy = upper.radius + upper.labelH + lower.radius + 8 - (lower.y - upper.y);
    if (oy <= 0) return;
    const push = 60 * STEP;
    if (ox < oy) {
      const s = a.x <= b.x ? 1 : -1;
      a.vx -= s * ox * push;
      b.vx += s * ox * push;
    } else {
      const s = a.y <= b.y ? 1 : -1;
      a.vy -= s * oy * push;
      b.vy += s * oy * push;
    }
  }

  private cool(): number {
    let motion = 0;
    for (const n of this.nodes) {
      const d = (n.floor - n.heat) * 0.045;
      n.heat += d;
      motion = Math.max(motion, Math.abs(d));
    }
    for (const e of this.edges) {
      const d = ((e.lit ? 0.55 : 0) - e.heat) * 0.045;
      e.heat += d;
      motion = Math.max(motion, Math.abs(d));
    }
    return motion;
  }

  private alignFilings(): number {
    this.pointerForce += ((this.pointer ? 1 : 0) - this.pointerForce) * 0.12;
    const poles: number[] = [];
    this.nodes.forEach((n, i) => poles.push(n.x, n.y, n.charge * (this.focus === i ? 2.2 : 1), n.heat * 420));
    const m = this.message();
    if (m) poles.push(m.x, m.y, 2.4, 1500);
    if (this.pointer) poles.push(this.pointer.x, this.pointer.y, 1.6 * this.pointerForce, 0);
    const p = Float32Array.from(poles);
    const f = this.filings;
    let change = 0;
    for (let i = 0; i < f.length; i += F) {
      const x = f[i]!, y = f[i + 1]!;
      let fx = 0, fy = 0, hot = 0;
      for (let k = 0; k < p.length; k += 4) {
        const dx = x - p[k]!, dy = y - p[k + 1]!;
        const inv = 1 / (dx * dx + dy * dy + 180);
        fx += dx * inv * p[k + 2]!;
        fy += dy * inv * p[k + 2]!;
        hot += p[k + 3]! * inv * inv * 420;
      }
      const mag = Math.sqrt(fx * fx + fy * fy);
      const inv = 1 / (mag + 1e-6);
      let tx = fx * inv, ty = fy * inv;
      const cx = f[i + 2]!, cy = f[i + 3]!;
      if (tx * cx + ty * cy < 0) { tx = -tx; ty = -ty; }
      const ex = tx - cx, ey = ty - cy;
      const nx = cx + ex * 0.16, ny = cy + ey * 0.16;
      const l = 1 / Math.max(Math.sqrt(nx * nx + ny * ny), 1e-6);
      f[i + 2] = nx * l;
      f[i + 3] = ny * l;
      const em = Math.min(mag * 55, 1) - f[i + 4]!;
      f[i + 4]! += em * 0.16;
      const eh = Math.min(hot, 1) - f[i + 5]!;
      f[i + 5]! += eh * (eh > 0 ? 0.5 : 0.05);
      change = Math.max(change, ex * ex + ey * ey, Math.abs(em), Math.abs(eh) * 0.3);
    }
    return change * 0.16;
  }
}

/** 선분을 이만큼의 밝기 단계로 묶어서 그린다. 하나씩 stroke하면 너무 느리다. */
const LEVELS = 6;

export class CanvasEngine extends Simulation implements GraphEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private colors = new Float32Array(9);

  constructor(canvas: HTMLCanvasElement, core: Uint8Array, anchors: Float32Array, edges: Uint16Array) {
    super(core, anchors, edges);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.canvas = canvas;
    this.ctx = ctx;
  }

  set_colors(rgb: Float32Array): void { this.colors.set(rgb); }
  restore(): void { this.draw(); }
  free(): void {}

  frame(dt: number): boolean {
    const active = this.advance(dt);
    this.draw();
    return active;
  }

  settle(): void {
    for (let i = 0; i < 900; i++) {
      this.step();
      if (!this.active()) break;
    }
    this.draw();
  }

  private color(heat: number, alpha: number): string {
    const c = this.colors;
    const mix = (i: number) => Math.round((c[i]! + (c[i + 6]! - c[i]!) * heat) * 255);
    return `rgba(${mix(0)},${mix(1)},${mix(2)},${alpha})`;
  }

  draw(): void {
    const { ctx, canvas, filings: f } = this;
    ctx.setTransform(canvas.width / this.w, 0, 0, canvas.height / this.h, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);

    ctx.lineWidth = 1.2;
    for (const hot of [false, true]) {
      const paths = Array.from({ length: LEVELS }, () => new Path2D());
      for (let i = 0; i < f.length; i += F) {
        const heat = f[i + 5]!;
        if (heat > 0.25 !== hot) continue;
        const half = (FILING_LENGTH * (0.35 + 0.65 * f[i + 4]!)) / 2;
        const alpha = f[i + 6]! * (0.1 + 0.34 * f[i + 4]! + 0.5 * heat);
        const path = paths[Math.min(Math.floor(alpha * LEVELS), LEVELS - 1)]!;
        path.moveTo(f[i]! - f[i + 2]! * half, f[i + 1]! - f[i + 3]! * half);
        path.lineTo(f[i]! + f[i + 2]! * half, f[i + 1]! + f[i + 3]! * half);
      }
      paths.forEach((path, level) => {
        ctx.strokeStyle = this.color(hot ? 1 : 0, (level + 0.5) / LEVELS);
        ctx.stroke(path);
      });
    }

    for (const e of this.edges) {
      const [a, b] = [this.nodes[e.a]!, this.nodes[e.b]!];
      const near = this.focus === e.a || this.focus === e.b;
      ctx.strokeStyle = this.color(e.heat, Math.min(0.3 + 0.45 * e.heat + (near ? 0.4 : 0), 1));
      ctx.lineWidth = 1.2 + 0.8 * e.heat;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    const c = this.colors;
    const paper = `rgb(${[3, 4, 5].map((i) => Math.round(c[i]! * 255)).join()})`;
    const disc = (x: number, y: number, r: number, fill: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };
    this.nodes.forEach((n, i) => {
      const ink = this.color(n.heat, 1);
      disc(n.x, n.y, n.radius, ink);
      disc(n.x, n.y, n.radius - (n.core ? 2 : 1.6), paper);
      const dot = n.core ? n.radius * 0.46 : n.radius * 0.3 * n.heat;
      if (dot > 0.5) disc(n.x, n.y, dot, ink);
      if (this.focus === i || this.drag === i) {
        ctx.strokeStyle = this.color(1, 1);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius + 5, 0, Math.PI * 2);
        ctx.stroke();
      }
    });
    const m = this.message();
    if (m) disc(m.x, m.y, 5, this.color(1, 1));
  }
}
