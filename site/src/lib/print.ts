/** 벽에 거는 작은 판화. 이름에서 모양을 정하므로 같은 이름은 언제나 같은 그림이 된다. */
export interface Shape {
  d: string;
  tone: 'sand' | 'sage' | 'wine' | 'walnut' | 'brass' | 'pale';
}

function hash(text: string): number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  return h >>> 0;
}

const circle = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`;
const arch = (x: number, w: number, top: number) => `M${x} 250V${top + w / 2}a${w / 2} ${w / 2} 0 0 1 ${w} 0V250Z`;
const hill = (y: number, bend: number, lean: number) => `M0 ${y}C${60 + lean} ${y - bend} ${130 + lean} ${y + bend * 0.6} 200 ${y - bend * 0.3}V250H0Z`;

/** 200 x 250 크기의 그림 */
export function print(name: string, index: number): Shape[] {
  const h = hash(name);
  const pick = (shift: number, range: number) => ((h >>> shift) & 0xff) % range;
  switch (index % 4) {
    case 0:
      return [
        { d: circle(70 + pick(0, 60), 78 + pick(4, 20), 34), tone: 'brass' },
        { d: hill(150 + pick(8, 12), 38, pick(12, 30)), tone: 'sand' },
        { d: hill(186, -30, pick(16, 40)), tone: 'sage' },
        { d: hill(222, 20, pick(20, 30)), tone: 'walnut' },
      ];
    case 1:
      return [
        { d: arch(24, 88, 62 + pick(0, 16)), tone: 'sand' },
        { d: arch(76, 100, 104 + pick(4, 14)), tone: 'wine' },
        { d: arch(104, 46, 158), tone: 'pale' },
        { d: circle(150, 58, 13), tone: 'brass' },
      ];
    case 2:
      return [
        { d: circle(100, 122, 66), tone: 'sand' },
        { d: 'M34 122a66 66 0 0 0 132 0Z', tone: 'sage' },
        { d: `M100 ${40 + pick(0, 10)}C132 86 132 150 100 206C68 150 68 86 100 ${40 + pick(0, 10)}Z`, tone: 'pale' },
        { d: 'M99.2 40V214h1.6V40Z', tone: 'walnut' },
      ];
    default:
      return [
        { d: 'M0 172H200V250H0Z', tone: 'sand' },
        { d: `M62 196c-16-30-10-52 4-62c6-5 6-16 4-26h30c-2 10-2 21 4 26c14 10 20 32 4 62Z`, tone: 'wine' },
        { d: `M84 108C80 78 64 62 48 ${50 + pick(0, 8)}C72 52 86 70 87 108Z`, tone: 'sage' },
        { d: `M86 108C88 70 104 48 128 ${36 + pick(4, 8)}C118 62 96 78 90 108Z`, tone: 'sage' },
        { d: circle(150, 88, 20), tone: 'brass' },
      ];
  }
}
