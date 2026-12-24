export const site = {
  url: 'https://limsejin9577.github.io',
  title: '임세진',
  description: '에이전트 시스템, 생성 모델, 컴퓨터 비전을 다루는 임세진의 작업과 기록입니다.',
} as const;

export const nav = [
  { href: '/posts/', label: '글' },
  { href: '/labs/', label: '랩' },
  { href: '/about/', label: '소개' },
  { href: '/agents/', label: '에이전트용' },
] as const;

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
