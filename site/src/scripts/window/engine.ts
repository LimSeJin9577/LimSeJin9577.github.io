/** Rust 엔진과 TypeScript 대체 구현이 함께 지키는 약속 */
export interface WindowEngine {
  set_colors(rgb: Float32Array): void;
  layout(w: number, h: number): void;
  frame(dt: number): boolean;
  draw(): void;
  breeze(strength: number): void;
  hush(): void;
  brush(u: number, w: number, du: number, dw: number): void;
  restore(): void;
  free(): void;
}

/** CSS 변수 이름. 엔진의 set_colors가 받는 순서와 같다. */
export const COLOR_VARS = [
  '--sky-high', '--sky-low', '--leaf', '--frame', '--cloth-light', '--cloth-shade', '--mote',
] as const;
