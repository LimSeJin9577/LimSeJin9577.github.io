/** 스크롤 위치에 있는 단계에 맞춰 그림의 노드와 선을 켠다. JS가 없으면 그림 전체가 켜진 채로 남는다. */
class StepScene extends HTMLElement {
  private observer: IntersectionObserver | null = null;

  connectedCallback(): void {
    const steps = [...this.querySelectorAll<HTMLElement>('.step')];
    if (!steps.length) return;
    this.dataset['live'] = '';
    this.activate(steps[0]!);
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) this.activate(e.target as HTMLElement);
      },
      { rootMargin: '-58% 0px -41% 0px' },
    );
    for (const s of steps) this.observer.observe(s);
  }

  disconnectedCallback(): void {
    this.observer?.disconnect();
  }

  private activate(step: HTMLElement): void {
    const nodes = new Set(step.dataset['focus']?.split(/\s+/));
    const edges = new Set(step.dataset['flow']?.split(/\s+/));
    this.querySelectorAll('.step').forEach((s) => s.toggleAttribute('data-on', s === step));
    this.querySelectorAll<SVGElement>('[data-id]').forEach((g) => g.toggleAttribute('data-on', nodes.has(g.dataset['id']!)));
    this.querySelectorAll<SVGElement>('[data-edge]').forEach((g) => g.toggleAttribute('data-on', edges.has(g.dataset['edge']!)));
  }
}

if (!customElements.get('step-scene')) customElements.define('step-scene', StepScene);
