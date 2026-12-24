/**
 * 랩은 아무 HTML이나 올릴 수 있는 자리라서, 할 수 있는 일을 미리 줄여 둔다.
 * - iframe sandbox="allow-scripts": 출처가 없는 문서가 되어 사이트의 저장소나 DOM에 닿지 못한다.
 * - 아래 CSP: 외부로 나가는 요청을 막는다. 랩에 필요한 파일은 같은 폴더에 둔다.
 */
export const LAB_CSP = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');

const META = `<meta http-equiv="Content-Security-Policy" content="${LAB_CSP}"><meta name="referrer" content="no-referrer">`;

/** CSP는 앞에 온 스크립트에는 적용되지 않으므로 반드시 문서의 맨 앞에 넣는다. */
export function hardenLab(html: string): string {
  const doctype = /^\uFEFF?\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? '';
  return `${doctype || '<!doctype html>'}${META}${html.slice(doctype.length)}`;
}
