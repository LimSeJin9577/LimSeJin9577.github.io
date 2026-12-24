import type { GraphEngine, GraphPayload } from './graph/types';

const NARROW = 720;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const dark = matchMedia('(prefers-color-scheme: dark)');

interface Shape {
  core: Uint8Array;
  anchors: Float32Array;
  edges: Uint16Array;
  /** 엔진 인덱스 → 원래 노드 인덱스 */
  ids: number[];
}

/** 좁은 화면에서는 노드를 줄인다. 엔진에는 남은 노드만 새 번호로 넘긴다. */
function shapeFor(data: GraphPayload, narrow: boolean): Shape {
  const ids = data.core.flatMap((_, i) => (narrow && data.narrow[i * 2] === null ? [] : [i]));
  const at = new Map(ids.map((id, k) => [id, k]));
  const from = narrow ? data.narrow : data.wide;
  const edges: number[] = [];
  for (let i = 0; i + 1 < data.edges.length; i += 2) {
    const [a, b] = [at.get(data.edges[i]!), at.get(data.edges[i + 1]!)];
    if (a !== undefined && b !== undefined) edges.push(a, b);
  }
  return {
    ids,
    core: Uint8Array.from(ids, (i) => data.core[i]!),
    anchors: Float32Array.from(ids.flatMap((i) => [from[i * 2]!, from[i * 2 + 1]!])),
    edges: Uint16Array.from(edges),
  };
}

type EngineKind = 'wasm' | 'canvas';
type Factory = (canvas: HTMLCanvasElement, s: Shape) => GraphEngine;

async function wasmFactory(): Promise<Factory> {
  const { default: init, Engine } = await import('../generated/engine/engine.js');
  await init();
  return (canvas, s) => new Engine(canvas, s.core, s.anchors, s.edges) as unknown as GraphEngine;
}

async function canvasFactory(): Promise<Factory> {
  const { CanvasEngine } = await import('./graph/fallback');
  return (canvas, s) => new CanvasEngine(canvas, s.core, s.anchors, s.edges);
}

class AgentGraph extends HTMLElement {
  private data!: GraphPayload;
  private canvas!: HTMLCanvasElement;
  private stage!: HTMLElement;
  private items: HTMLElement[] = [];
  private shape!: Shape;
  private engine: GraphEngine | null = null;
  private factory: Factory | null = null;
  private kind: EngineKind = 'wasm';
  private narrow = false;
  private xy = new Float32Array(0);
  private origin = { x: 0, y: 0 };
  private visible = false;
  private lost = false;
  private raf = 0;
  private last = 0;
  private task = -1;
  private shown = 0;
  private press: { i: number; x: number; y: number; moved: boolean } | null = null;
  private started = false;
  private abort = new AbortController();
  private observers: { disconnect(): void }[] = [];

  connectedCallback(): void {
    const canvas = this.querySelector('canvas');
    const stage = this.querySelector<HTMLElement>('[data-stage]');
    if (this.started || !canvas || !stage || !this.dataset['graph']) return;
    this.started = true;
    this.data = JSON.parse(this.dataset['graph']) as GraphPayload;
    this.canvas = canvas;
    this.stage = stage;
    this.items = [...stage.querySelectorAll<HTMLElement>('[data-node]')];
    this.wireControls();

    // 화면에 보이고, 브라우저가 한가해진 뒤에야 엔진을 내려받는다.
    const io = new IntersectionObserver(([entry]) => {
      this.visible = entry?.isIntersecting ?? false;
      if (this.visible && !this.engine) this.whenIdle(() => void this.boot());
      this.wake();
    });
    io.observe(this);
    this.observers.push(io);
  }

  disconnectedCallback(): void {
    this.abort.abort();
    for (const o of this.observers) o.disconnect();
    cancelAnimationFrame(this.raf);
    this.engine?.free();
    this.engine = null;
  }

  private whenIdle(fn: () => void): void {
    const go = () =>
      'requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 200);
    if (document.readyState === 'complete') go();
    else addEventListener('load', go, { once: true, signal: this.abort.signal });
  }

  private booting = false;
  private async boot(): Promise<void> {
    if (this.booting || this.engine) return;
    this.booting = true;
    this.narrow = this.clientWidth < NARROW;
    this.shape = shapeFor(this.data, this.narrow);
    try {
      this.factory = await wasmFactory();
      this.engine = this.factory(this.canvas, this.shape);
    } catch (error) {
      // WASM 차단, WebGL2 미지원, 셰이더 실패 모두 여기로 온다. 같은 그래프를 Canvas 2D로 그린다.
      console.info('[agent-graph] Canvas 2D로 전환:', error instanceof Error ? error.message : error);
      this.kind = 'canvas';
      const fresh = this.canvas.cloneNode() as HTMLCanvasElement;
      this.canvas.replaceWith(fresh);
      this.canvas = fresh;
      try {
        this.factory = await canvasFactory();
        this.engine = this.factory(this.canvas, this.shape);
      } catch {
        return; // 캔버스가 아예 없으면 처음부터 있던 링크 목록이 그대로 남는다.
      }
    }
    if (this.abort.signal.aborted) return;
    this.dataset['engine'] = this.kind;
    this.wireCanvas();
    this.wirePointer();
    this.wireEnvironment();
    await document.fonts.ready;
    this.relayout();
    this.dataset['ready'] = '';
    if (this.data.tasks.length) this.runTask(0);
  }

  // --- 화면 맞추기 -----------------------------------------------------------

  private recolor(): void {
    const style = getComputedStyle(this);
    const rgb = ['--ink', '--paper', '--hot'].flatMap((name) => {
      // @property로 등록한 색이라 항상 rgb(r, g, b) 꼴로 나온다.
      const parts = style.getPropertyValue(name).match(/[\d.]+/g) ?? [];
      return [0, 1, 2].map((i) => Number(parts[i] ?? 0) / 255);
    });
    this.engine?.set_colors(Float32Array.from(rgb));
  }

  private relayout(): void {
    let engine = this.engine;
    if (!engine || !this.factory) return;
    const [w, h] = [this.clientWidth, this.clientHeight];
    if (!w || !h) return;

    const narrow = w < NARROW;
    if (narrow !== this.narrow) {
      this.narrow = narrow;
      this.shape = shapeFor(this.data, narrow);
      engine.free();
      engine = this.engine = this.factory(this.canvas, this.shape);
      if (this.task >= 0) this.finishTask();
    }
    this.dataset['live'] = '';
    const live = new Set(this.shape.ids);
    this.items.forEach((el, i) => (el.hidden = !live.has(i)));

    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    const box = this.getBoundingClientRect();
    const area = this.stage.getBoundingClientRect();
    this.origin = { x: area.left - box.left, y: area.top - box.top };
    this.shape.ids.forEach((id, k) => {
      const label = this.items[id]!.firstElementChild as HTMLElement;
      engine.set_label(k, label.offsetWidth / 2, label.offsetHeight);
    });
    this.xy = new Float32Array(this.shape.ids.length * 2);
    this.recolor();
    const spacing = this.kind === 'wasm' ? 15 : 24;
    engine.layout(w, h, this.origin.x, this.origin.y, area.width, area.height, spacing);
    if (reduced.matches) engine.settle();
    else engine.draw();
    this.placeLabels();
    this.wake();
  }

  private placeLabels(): void {
    this.engine?.positions(this.xy);
    this.shape.ids.forEach((id, k) => {
      const x = this.xy[k * 2]! - this.origin.x;
      const y = this.xy[k * 2 + 1]! - this.origin.y;
      this.items[id]!.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    });
  }

  // --- 루프: 변화가 없으면 스스로 멈춘다 --------------------------------------

  private wake(): void {
    const idle = !this.engine || !this.visible || this.lost || document.hidden || reduced.matches;
    if (idle || this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
    this.dataset['running'] = '';
  }

  private tick = (now: number): void => {
    this.raf = 0;
    if (!this.engine || this.lost) return;
    const active = this.engine.frame(Math.max(now - this.last, 0) / 1000);
    this.last = now;
    this.placeLabels();
    this.showProgress(this.engine.reached());
    if (active && this.visible && !document.hidden) this.raf = requestAnimationFrame(this.tick);
    else delete this.dataset['running'];
  };

  // --- 태스크 ---------------------------------------------------------------

  private wireControls(): void {
    const { signal } = this.abort;
    this.querySelectorAll<HTMLButtonElement>('[data-task]').forEach((b) => {
      b.addEventListener('click', () => this.runTask(Number(b.dataset['task'])), { signal });
    });
  }

  private runTask(i: number): void {
    const task = this.data.tasks[i];
    if (!task) return;
    this.task = i;
    this.shown = 0;
    this.querySelectorAll<HTMLElement>('[data-task]').forEach((b) =>
      b.setAttribute('aria-pressed', String(Number(b.dataset['task']) === i)),
    );
    this.querySelectorAll<HTMLElement>('[data-log]').forEach((l) => (l.hidden = Number(l.dataset['log']) !== i));
    this.steps().forEach((s) => s.removeAttribute('data-on'));

    const at = new Map(this.shape?.ids.map((id, k) => [id, k]));
    const path = task.path.map((id) => at.get(id) ?? -1);
    if (!this.engine || path.includes(-1) || !this.engine.run(Uint16Array.from(path))) {
      this.finishTask();
      return;
    }
    if (reduced.matches) {
      this.engine.settle();
      this.finishTask();
    } else {
      this.showProgress(1);
      this.wake();
    }
  }

  private steps(): HTMLElement[] {
    return [...this.querySelectorAll<HTMLElement>(`[data-log="${this.task}"] > li`)];
  }

  private showProgress(reached: number): void {
    if (this.task < 0 || reached === this.shown) return;
    this.shown = reached;
    const at = this.data.tasks[this.task]!.at;
    this.steps().forEach((s, k) => s.toggleAttribute('data-on', reached >= at[k]!));
  }

  private finishTask(): void {
    this.showProgress(Number.MAX_SAFE_INTEGER);
  }

  // --- 입력 -----------------------------------------------------------------

  private focusNode(k: number): void {
    this.engine?.set_focus(k);
    this.stage.classList.toggle('on-node', k >= 0);
    if (reduced.matches) this.engine?.draw();
    else this.wake();
  }

  private wirePointer(): void {
    const { signal } = this.abort;
    const local = (e: PointerEvent) => {
      const box = this.getBoundingClientRect();
      return { x: e.clientX - box.left, y: e.clientY - box.top };
    };
    const itemAt = (target: EventTarget | null) => {
      const el = target instanceof Element ? target.closest<HTMLElement>('[data-node]') : null;
      return el ? this.shape.ids.indexOf(Number(el.dataset['node'])) : -1;
    };
    const end = () => {
      this.press = null;
      this.engine?.release();
      this.wake();
    };

    this.addEventListener('pointermove', (e) => {
      if (!this.engine) return;
      const p = local(e);
      if (this.press) {
        this.press.moved ||= Math.hypot(p.x - this.press.x, p.y - this.press.y) > 5;
        if (this.press.moved && !reduced.matches) this.engine.grab(this.press.i);
      } else {
        const hit = this.engine.hit(p.x, p.y);
        this.focusNode(hit >= 0 ? hit : itemAt(e.target));
      }
      if (!reduced.matches) this.engine.pointer_move(p.x, p.y);
      this.wake();
    }, { signal });

    this.addEventListener('pointerdown', (e) => {
      if (!this.engine || e.button !== 0 || itemAt(e.target) >= 0) return;
      const p = local(e);
      const i = this.engine.hit(p.x, p.y);
      if (i < 0) return;
      this.press = { i, ...p, moved: false };
      this.stage.setPointerCapture(e.pointerId);
    }, { signal });

    this.addEventListener('pointerup', (e) => {
      const press = this.press;
      end();
      if (press && !press.moved) {
        (this.items[this.shape.ids[press.i]!]!.firstElementChild as HTMLElement).click();
      }
      if (e.pointerType !== 'mouse') this.engine?.pointer_leave();
    }, { signal });
    this.addEventListener('pointercancel', () => { end(); this.engine?.pointer_leave(); }, { signal });
    this.addEventListener('pointerleave', () => {
      if (this.press) return;
      this.engine?.pointer_leave();
      this.focusNode(-1);
    }, { signal });

    this.stage.addEventListener('focusin', (e) => this.focusNode(itemAt(e.target)), { signal });
    this.stage.addEventListener('focusout', () => this.focusNode(-1), { signal });

    const note = this.querySelector<HTMLElement>('[data-note]');
    this.stage.addEventListener('click', (e) => {
      const button = e.target instanceof Element ? e.target.closest<HTMLElement>('button[data-text]') : null;
      if (!button || !note) return;
      note.textContent = `${button.textContent}: ${button.dataset['text']}`;
    }, { signal });
  }

  // --- 환경 변화 --------------------------------------------------------------

  private wireCanvas(): void {
    const { signal } = this.abort;
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      delete this.dataset['running'];
    }, { signal });
    this.canvas.addEventListener('webglcontextrestored', () => {
      try {
        this.engine?.restore();
        this.lost = false;
        this.relayout();
      } catch (error) {
        console.info('[agent-graph] 컨텍스트를 복구하지 못했습니다:', error);
      }
    }, { signal });
  }

  private wireEnvironment(): void {
    const { signal } = this.abort;
    const ro = new ResizeObserver(() => this.relayout());
    ro.observe(this);
    ro.observe(this.stage);
    const theme = new MutationObserver(() => this.repaint());
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    this.observers.push(ro, theme);
    dark.addEventListener('change', () => this.repaint(), { signal });
    reduced.addEventListener('change', () => {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      delete this.dataset['running'];
      if (this.engine && reduced.matches) {
        this.engine.pointer_leave();
        this.engine.settle();
        this.finishTask();
        this.placeLabels();
      } else this.wake();
    }, { signal });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
      } else this.wake();
    }, { signal });
  }

  private repaint(): void {
    this.recolor();
    if (!this.lost) this.engine?.draw();
  }
}

if (!customElements.get('agent-graph')) customElements.define('agent-graph', AgentGraph);
