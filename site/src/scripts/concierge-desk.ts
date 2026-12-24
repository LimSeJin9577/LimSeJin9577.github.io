/** 질문을 고르면 준비해 둔 과정을 한 줄씩 보여 준다. JS가 없으면 첫 질문의 답이 펼쳐진 채로 있다. */
const PACE = 1300;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

class ConciergeDesk extends HTMLElement {
  private timer = 0;

  connectedCallback(): void {
    this.querySelectorAll<HTMLButtonElement>('[data-ask]').forEach((b) => {
      b.addEventListener('click', () => this.ask(Number(b.dataset['ask'])));
    });
  }

  disconnectedCallback(): void {
    clearTimeout(this.timer);
  }

  private ask(i: number): void {
    clearTimeout(this.timer);
    this.querySelectorAll<HTMLElement>('[data-ask]').forEach((b) =>
      b.setAttribute('aria-pressed', String(Number(b.dataset['ask']) === i)),
    );
    this.querySelectorAll<HTMLElement>('[data-reply]').forEach((r) => (r.hidden = Number(r.dataset['reply']) !== i));
    const steps = [...this.querySelectorAll<HTMLElement>(`[data-reply="${i}"] li`)];
    const status = this.querySelector<HTMLElement>('[data-status]');
    if (status) status.textContent = '';
    if (!reduced.matches) steps.forEach((s) => s.removeAttribute('data-on'));

    const show = (k: number): void => {
      const step = steps[k];
      if (!step) {
        this.light('', '');
        // 과정은 눈으로 따라가고, 스크린 리더에는 답만 한 번 읽어 준다.
        if (status) status.textContent = steps.at(-1)?.querySelector('.what')?.textContent ?? '';
        return;
      }
      step.setAttribute('data-on', '');
      this.light(step.dataset['focus'] ?? '', step.dataset['flow'] ?? '');
      if (reduced.matches) show(k + 1);
      else this.timer = window.setTimeout(() => show(k + 1), PACE);
    };
    show(0);
  }

  /** 그림에서 지금 단계만 밝힌다. 빈 값이면 전체를 고르게 되돌린다. */
  private light(focus: string, flow: string): void {
    const nodes = new Set(focus.split(' '));
    const edges = new Set(flow.split(' '));
    this.toggleAttribute('data-live', focus !== '');
    this.querySelectorAll<SVGElement>('[data-id]').forEach((g) => g.toggleAttribute('data-on', nodes.has(g.dataset['id']!)));
    this.querySelectorAll<SVGElement>('[data-edge]').forEach((g) => g.toggleAttribute('data-on', edges.has(g.dataset['edge']!)));
  }
}

if (!customElements.get('concierge-desk')) customElements.define('concierge-desk', ConciergeDesk);
