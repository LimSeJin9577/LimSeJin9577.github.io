# 보안

## 신고

문제를 찾으셨다면 공개 이슈 대신 GitHub의 [비공개 취약점 신고](https://github.com/LimSeJin9577/limsejin9577.github.io/security/advisories/new)로 알려주세요. 저장소 설정에서 이 기능이 켜져 있어야 합니다(Settings → Security → Private vulnerability reporting).

## 이 사이트가 지키는 것

- 서버, 쿠키, 분석 도구, 외부 요청이 없다. 저장하는 것은 브라우저 localStorage의 테마 값 하나뿐이다.
- 모든 페이지에 CSP가 있다. 인라인 스크립트와 인라인 스타일, 외부 출처를 막고 Trusted Types를 강제한다.
- 랩(`public/labs`)은 `sandbox="allow-scripts"` iframe 안에서 돌고, 빌드할 때 외부 요청을 막는 CSP가 들어간다.
- 이메일, 전화번호로 보이는 값이나 `TODO`가 공개 프로필에 있으면 빌드가 실패한다.
- 의존성은 정확한 버전과 잠금 파일로 고정하고, CI에서 `npm audit`과 `cargo deny`를 돌린다. GitHub Actions는 커밋 SHA로 고정한다.

## meta 태그 CSP로는 안 되는 것

GitHub Pages는 응답 헤더를 바꿀 수 없어서 CSP를 `<meta>`로 건다. 그래서 다음은 막지 못한다.

- `frame-ancestors`: 다른 사이트가 이 사이트를 iframe에 넣는 것을 막을 수 없다. 로그인이나 결제처럼 속여서 누르게 할 버튼이 없어서 위험은 낮다.
- HSTS, `X-Content-Type-Options`, `Permissions-Policy` 같은 헤더는 직접 정할 수 없다.
- CSP 위반 보고(`report-to`)도 쓸 수 없다.

자기 도메인을 Cloudflare 같은 프록시 뒤에 두면 응답 헤더 규칙으로 위 항목을 모두 채울 수 있다. 그때는 `src/lib/site.ts`의 CSP를 헤더로 옮기고 `frame-ancestors 'none'`을 더한다.

랩 주소(`/labs/이름/index.html`)를 직접 열면 iframe의 sandbox는 적용되지 않는다. CSP만 남는다. 같은 출처에 지킬 정보가 없어서 지금은 괜찮지만, 로그인 기능을 붙이게 되면 랩을 다른 도메인으로 옮겨야 한다.
