import { COLOR_VARS, type WindowEngine } from './window/engine';

/** 바람과 바람 사이에 완전히 쉬는 시간. 이동안은 프레임을 하나도 그리지 않는다. */
const REST = 7000;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const dark = matchMedia('(prefers-color-scheme: dark)');

type Factory = (canvas: HTMLCanvasElement) => WindowEngine;

async function wasmFactory(motesOnly: boolean): Promise<Factory> {
  const { default: init, Engine } = await import('../generated/engine/engine.js');
  await init();
  return (canvas) => new Engine(canvas, motesOnly) as unknown as WindowEngine;
}

async function canvasFactory(motesOnly: boolean): Promise<Factory> {
  const { CanvasEngine } = await import('./window/fallback');
  return (canvas) => new CanvasEngine(canvas, motesOnly);
}

/** 로비의 창. 바람이 한 번 불고 나면 잠들었다가, 잠시 뒤 다시 분다. */
class WindowLight extends HTMLElement {
  private canvas!: HTMLCanvasElement;
  private engine: WindowEngine | null = null;
  private booting = false;
  private visible = false;
  private lost = false;
  private windy = true;
  private raf = 0;
  private last = 0;
  private rest = 0;
  private hand: { x: number; y: number } | null = null;
  private abort = new AbortController();
  private observers: { disconnect(): void }[] = [];

  connectedCallback(): void {
    const canvas = this.querySelector('canvas');
    if (!canvas || this.canvas) return;
    this.canvas = canvas;
    const io = new IntersectionObserver(([entry]) => {
      this.visible = entry?.isIntersecting ?? false;
      if (this.visible && !this.engine) this.whenIdle(() => void this.boot());
      else if (this.visible) this.stir();
      else this.pause();
    });
    io.observe(this);
    this.observers.push(io);
  }

  disconnectedCallback(): void {
    this.abort.abort();
    for (const o of this.observers) o.disconnect();
    this.pause();
    this.engine?.free();
    this.engine = null;
  }

  /** 글과 그림이 다 나온 뒤, 브라우저가 한가할 때 엔진을 내려받는다. */
  private whenIdle(fn: () => void): void {
    const go = () =>
      'requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 200);
    if (document.readyState === 'complete') go();
    else addEventListener('load', go, { once: true, signal: this.abort.signal });
  }

  private async boot(): Promise<void> {
    if (this.booting) return;
    this.booting = true;
    const motesOnly = 'motesOnly' in this.dataset;
    let kind = 'wasm';
    try {
      this.engine = (await wasmFactory(motesOnly))(this.canvas);
    } catch (error) {
      // WASM 차단, WebGL2 미지원, 셰이더 실패 모두 여기로 온다.
      console.info('[window] Canvas 2D로 전환:', error instanceof Error ? error.message : error);
      kind = 'canvas';
      const fresh = this.canvas.cloneNode() as HTMLCanvasElement;
      this.canvas.replaceWith(fresh);
      this.canvas = fresh;
      try {
        this.engine = (await canvasFactory(motesOnly))(this.canvas);
      } catch {
        return; // CSS로 그린 창이 그대로 남는다.
      }
    }
    if (this.abort.signal.aborted) return;
    this.listen();
    this.relayout();
    this.dataset['engine'] = kind;
    this.stir();
  }

  private relayout(): void {
    const [w, h] = [this.canvas.clientWidth, this.canvas.clientHeight];
    if (!this.engine || !w || !h) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.engine.layout(w, h);
    this.repaint();
  }

  private repaint(): void {
    const style = getComputedStyle(this);
    const rgb = COLOR_VARS.flatMap((name) => {
      // @property로 등록한 색이라 항상 rgb(r, g, b) 꼴로 나온다.
      const parts = style.getPropertyValue(name).match(/[\d.]+/g) ?? [];
      return [0, 1, 2].map((i) => Number(parts[i] ?? 0) / 255);
    });
    this.engine?.set_colors(Float32Array.from(rgb));
    if (!this.lost) this.engine?.draw();
  }

  /** 움직여도 되는 상황이면 바람을 들이고 루프를 켠다. */
  private stir(): void {
    clearTimeout(this.rest);
    if (!this.windy || reduced.matches || !this.visible || document.hidden) return;
    this.engine?.breeze(0.9);
    this.wake();
  }

  private wake(): void {
    const idle = !this.engine || !this.visible || this.lost || document.hidden || reduced.matches;
    if (idle || this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
    this.dataset['running'] = '';
  }

  private pause(): void {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.rest);
    this.raf = 0;
    delete this.dataset['running'];
  }

  private tick = (now: number): void => {
    this.raf = 0;
    if (!this.engine) return;
    const active = this.engine.frame(Math.max(now - this.last, 0) / 1000);
    this.last = now;
    if (active) {
      this.raf = requestAnimationFrame(this.tick);
      return;
    }
    delete this.dataset['running'];
    if (this.windy) this.rest = window.setTimeout(() => this.stir(), REST);
  };

  private listen(): void {
    const { signal } = this.abort;
    const button = this.querySelector<HTMLButtonElement>('[data-wind]');
    if (button && !reduced.matches) {
      button.hidden = false;
      button.addEventListener('click', () => {
        this.windy = !this.windy;
        button.textContent = this.windy ? '바람 멈추기' : '바람 들이기';
        if (this.windy) this.stir();
        else {
          clearTimeout(this.rest);
          this.engine?.hush();
        }
      }, { signal });
    }

    this.addEventListener('pointermove', (e) => {
      if (reduced.matches || !this.engine) return;
      const box = this.canvas.getBoundingClientRect();
      const p = { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height };
      if (this.hand) this.engine.brush(p.x, p.y, p.x - this.hand.x, p.y - this.hand.y);
      this.hand = p;
      clearTimeout(this.rest);
      this.wake();
    }, { signal });
    this.addEventListener('pointerleave', () => { this.hand = null; }, { signal });

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
      this.pause();
    }, { signal });
    this.canvas.addEventListener('webglcontextrestored', () => {
      try {
        this.engine?.restore();
        this.lost = false;
        this.relayout();
        this.stir();
      } catch (error) {
        console.info('[window] 컨텍스트를 복구하지 못했습니다:', error);
      }
    }, { signal });

    const ro = new ResizeObserver(() => this.relayout());
    ro.observe(this.canvas);
    const theme = new MutationObserver(() => this.repaint());
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    this.observers.push(ro, theme);
    dark.addEventListener('change', () => this.repaint(), { signal });
    reduced.addEventListener('change', () => {
      if (button) button.hidden = reduced.matches;
      if (reduced.matches) this.pause();
      else this.stir();
    }, { signal });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
      else if (this.visible) this.stir();
    }, { signal });
  }
}

if (!customElements.get('window-light')) customElements.define('window-light', WindowLight);
