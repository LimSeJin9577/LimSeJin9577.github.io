export const site = {
  url: 'https://limsejin9577.github.io',
  title: '임세진',
  description: '포스코DX에서 일하는 임세진의 작업과 글을 모아 둔 곳입니다. 천천히 둘러보다 가세요.',
} as const;

export const nav = [
  { href: '/posts/', label: '글' },
  { href: '/labs/', label: '랩' },
  { href: '/about/', label: '소개' },
  { href: '/agents/', label: '컨시어지' },
] as const;

/** 페이지 끝에서 다음으로 권할 곳. 이름만으로는 헷갈릴 수 있어서 무엇이 있는지 함께 적는다. */
export const rooms = {
  lobby: { href: '/', kind: '처음으로', name: '로비', text: '들어온 곳으로 돌아갑니다.' },
  library: { href: '/posts/', kind: '글', name: '라이브러리', text: '공부하면서 적어 둔 글이 꽂혀 있습니다.' },
  atelier: { href: '/labs/', kind: '랩', name: '아틀리에', text: '직접 만져볼 수 있는 작은 실험이 있습니다.' },
  parlor: { href: '/about/', kind: '소개', name: '응접실', text: '무슨 일을 하고 무엇을 만들었는지 적어 두었습니다.' },
  concierge: { href: '/agents/', kind: '에이전트', name: '컨시어지', text: '궁금한 것을 물으면 찾는 과정까지 보여 드립니다.' },
} as const;

export type Room = { href: string; kind: string; name: string; text: string };

/**
 * GitHub Pages는 응답 헤더를 바꿀 수 없어서 meta 태그로 건다.
 * trusted-types 'none': DOM에 문자열을 HTML로 넣는 코드가 아예 실행되지 않는다.
 */
export const CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
  "require-trusted-types-for 'script'",
  "trusted-types 'none'",
].join('; ');
