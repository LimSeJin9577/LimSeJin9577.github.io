/** 사진을 넣을 수 있는 자리. 파일이 없으면 CSS와 SVG로 그린 모습이 그대로 나온다. */
export interface PhotoSlot {
  /** 만들어 둘 가로 크기. 원본보다 큰 것은 건너뛴다. */
  widths: number[];
  /** 가장 큰 AVIF 한 장의 한도 */
  maxBytes: number;
  /** 이보다 작은 원본은 흐려 보인다고 알려준다. */
  minWidth: number;
  alt: string;
}
const KB = 1024;
const wide = { widths: [640, 1024, 1600], maxBytes: 120 * KB, minWidth: 1600 };
const portrait = { widths: [480, 800, 1120], maxBytes: 120 * KB, minWidth: 1120 };
const hero = { widths: [768, 1280, 1920, 2400], maxBytes: 180 * KB, minWidth: 2400 };

export const slots = {
  'lobby-day': { ...hero, alt: '아침 햇살이 드는 조용한 로비' },
  'lobby-evening': { ...hero, alt: '등불을 켠 저녁의 로비' },
  library: { ...wide, alt: '책이 꽂힌 서재' },
  atelier: { ...wide, alt: '도구가 놓인 작업대' },
  guestbook: { ...portrait, alt: '책상 위에 펼쳐 둔 방명록과 펜' },
  concierge: { ...portrait, alt: '데스크 위의 황동 벨' },
  og: { widths: [1200], maxBytes: 120 * KB, minWidth: 1200, alt: '' },
} satisfies Record<string, PhotoSlot>;

export type SlotName = keyof typeof slots;
export const PHOTO_FILE = /^(.+)\.(jpe?g|png|webp)$/i;
