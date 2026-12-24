# limsejin9577.github.io

임세진의 포트폴리오이자 기술 블로그입니다. Astro로 만든 정적 사이트이고, 첫 화면의 창과 커튼은 Rust를 WebAssembly로 빌드해서 그립니다.

`main`에 push하면 GitHub Actions가 검사하고 배포합니다. 코드를 몰라도 아래 네 가지만 알면 됩니다.

## 글 올리기

```sh
npm run new:post "글 제목" my-post-address
```

`src/content/posts/my-post-address.mdx`가 생깁니다. 파일 이름이 주소가 됩니다. 직접 `.md`나 `.mdx` 파일을 만들어 넣어도 똑같습니다.

```yaml
---
title: 글 제목
description: 목록과 검색 결과에 나올 한 문장
date: 2026-12-24
tags: [에이전트]
draft: true # 이 줄을 지우면 공개됩니다
---
```

`draft: true`인 글은 `npm run dev`에서만 보입니다. 배포된 사이트, RSS, llms.txt에는 나오지 않습니다.

### 글에서 쓸 수 있는 움직이는 그림

`.mdx` 파일에서 import 없이 바로 씁니다.

````mdx
<Flow
  caption="그림 설명. 스크린 리더와 마크다운 원문에도 들어갑니다."
  nodes={[
    { id: 'a', label: '계획', x: 0, y: 0 },
    { id: 'b', label: '도구', x: 1, y: 0 },
  ]}
  edges={[['a', 'b']]}
/>

<Scrolly caption="..." nodes={[...]} edges={[...]}>
  <Step title="첫 단계" focus="a" flow="a>b">
    이 단계를 읽는 동안 a와 a→b 선이 켜집니다.
  </Step>
</Scrolly>

<Bars unit="ms" caption="막대 설명" items={[{ label: '빠른 쪽', value: 1.2, limit: 5 }]} />

<Callout title="참고">강조할 내용</Callout>

<Lab id="filings" />

```ts title="파일이름.ts" {2,4-6}
// 2번째 줄과 4~6번째 줄이 강조됩니다
```
````

`x`, `y`는 칸 번호입니다. 가로는 3칸까지가 휴대폰에서 읽기 좋습니다. MDX에서는 본문에 `<`나 `{`를 그대로 쓰면 오류가 나므로 백틱으로 감싸세요.

## 직접 만든 HTML 올리기 (랩)

1. `public/labs/이름/index.html`에 파일을 넣습니다. 필요한 JS, CSS, 이미지도 같은 폴더에 둡니다.
2. `src/content/labs/이름.yaml`을 만듭니다.

```yaml
title: 제목
description: 한 문장 설명
date: 2026-12-24
height: medium # short, medium, tall
```

`/labs/`에 자동으로 나옵니다. 랩은 샌드박스 안에서 돕니다. 그래서 다음은 안 됩니다.

- CDN이나 외부 API 부르기. 라이브러리는 폴더 안에 복사해 두세요.
- `localStorage`, 쿠키, 사이트의 다른 부분 건드리기.
- `alert()`나 새 창 열기, `eval()`.
- `<script type="module" src="...">`와 `fetch()`는 서버 설정에 따라 막힐 수 있습니다. 일반 `<script>`가 안전합니다.

## 경력, 기술, 프로젝트 고치기

`src/data/profile.yaml` 하나만 고치면 첫 화면, 소개, JSON, llms.txt가 같이 바뀝니다.

지금 `TODO:`로 시작하는 항목들은 자리만 잡아둔 것이고 `draft: true`라서 사이트에 나오지 않습니다. 내용을 채우고 `draft: true` 줄을 지우면 공개됩니다. 형식이 틀리면 빌드가 멈추고 어느 항목이 문제인지 한국어로 알려줍니다.

`greeting`은 첫 화면의 인사말입니다. `featured: true`인 프로젝트는 첫 화면에 액자로 걸립니다. 액자 속 그림은 프로젝트 `id`에서 자동으로 만들어집니다.

## 사진 넣기

`src/assets/photos/`에 아래 이름으로 넣기만 하면 됩니다. 확장자는 `.jpg`, `.png`, `.webp` 중 아무거나 괜찮습니다. 일부만 넣어도 되고, 하나도 없으면 지금처럼 그림으로 그린 모습이 나옵니다.

| 파일 이름 | 나오는 곳 | 비율 | 권장 최소 크기 |
| --- | --- | --- | --- |
| `lobby-day` | 첫 화면 (낮) | 가로 16:9 | 2400 x 1350 |
| `lobby-evening` | 첫 화면 (저녁) | 가로 16:9 | 2400 x 1350 |
| `library` | 글 목록 위 | 가로 16:9 | 1600 x 900 |
| `atelier` | 랩 위 | 가로 16:9 | 1600 x 900 |
| `guestbook` | 소개 옆, 아치 모양으로 잘림 | 세로 4:5 | 1120 x 1400 |
| `concierge` | 컨시어지 옆, 아치 모양으로 잘림 | 세로 4:5 | 1120 x 1400 |
| `og` | 링크를 공유할 때 나오는 카드 | 1200 x 630 | 1200 x 630 |

- `lobby-day`와 `lobby-evening` 중 하나만 있으면 낮과 저녁에 모두 그 사진을 씁니다.
- 로비 사진은 왼쪽 아래에 인사말 카드가 겹칩니다. 중요한 것은 가운데나 오른쪽에 두는 편이 좋습니다. 아치로 잘리는 사진은 위쪽 양 모서리가 가려집니다.
- 압축은 직접 하지 않아도 됩니다. 빌드가 AVIF와 WebP로 바꾸면서 한도(로비 180 KB, 나머지 120 KB) 안에 들어오는 가장 좋은 화질을 찾고, 위치 정보 같은 메타데이터도 지웁니다.
- 원본은 저장소에 그대로 올라갑니다. 공개 저장소라면 원본의 위치 정보까지 공개되므로, 휴대폰으로 찍은 사진은 올리기 전에 지우세요. 한 장에 5 MB를 넘기지 않는 편이 좋습니다.
- 사진 설명(대체 텍스트)은 `src/lib/photo-slots.ts`에 있습니다. 사진이 설명과 다르면 거기만 고치면 됩니다.

## 미리 보기

[Node.js](https://nodejs.org) 22.23.4 이상이 필요합니다. 이 폴더에서 실행합니다.

```sh
npm ci          # 처음 한 번
npm run dev     # http://localhost:4321
```

Rust는 없어도 됩니다. 없으면 첫 화면의 커튼이 Canvas 2D 판으로 나오고, 배포할 때 GitHub Actions가 Rust 판으로 빌드합니다.

배포와 똑같은 상태로 보려면 `npm run build` 다음 `npm run preview`를 실행합니다. CSP는 이때만 적용됩니다.

## 공개하기

```sh
git add .
git commit -m "글: 제목"
git push origin main
```

몇 분 뒤 반영됩니다. 저장소의 Actions 탭에서 진행 상황을 볼 수 있습니다. 검사에서 걸리면 배포되지 않고 이전 사이트가 그대로 남습니다.

처음 한 번은 Settings → Pages → Source가 GitHub Actions인지 확인하세요.

## 개발

| 명령 | 하는 일 |
| --- | --- |
| `npm run build` | 폰트 추리기, 엔진 빌드, 사이트 빌드, 결과 검사 |
| `npm run check` | 타입 검사 |
| `npm run test:browser` | 빌드 결과를 실제 브라우저로 확인. 처음에 `npx playwright install chromium` 필요 |
| `npm test` | 스키마, 마크다운 변환, 색 대비, 대체 엔진 테스트 |
| `npm run test:engine` | Rust 포맷, clippy, 테스트 |
| `npm run bench` | Rust와 TypeScript 계산 속도 비교 |

Rust 쪽을 고치려면 [rustup](https://rustup.rs)과 `cargo install wasm-bindgen-cli --version 0.2.130 --locked`가 필요합니다. 이 버전은 `engine/Cargo.toml`의 `wasm-bindgen`과 같아야 합니다.

```
engine/                 Rust 크레이트: sim.rs(커튼과 먼지 계산), render.rs(WebGL2)
src/data/profile.yaml   프로필 원본
src/content/            글과 랩 정보
src/assets/photos/      사진 (없어도 됨)
src/components/         방, 문, 서가와 글에서 쓰는 컴포넌트
src/scripts/            브라우저 코드. window/fallback.ts는 엔진의 Canvas 2D 판
src/lib/                스키마, 컨시어지 시연, 마크다운 변환, CSP
scripts/                빌드 도구와 결과 검사
```

`engine/src/sim.rs`와 `src/scripts/window/fallback.ts`는 같은 계산입니다. 한쪽을 고치면 다른 쪽도 고쳐야 합니다.

`package.json`의 `overrides`는 svgo가 쓰는 `css-select`, `css-what`의 알려진 취약점을 막으려고 넣었습니다. svgo가 새 버전을 쓰기 시작하면 지워도 됩니다.

## 보안

[SECURITY.md](SECURITY.md)에 지키는 것과, GitHub Pages라서 못 하는 것을 적어뒀습니다.

## 라이선스

코드는 MIT, 글과 그림의 저작권은 임세진에게 있습니다. 폰트는 고운바탕, 고운돋움, IBM Plex Mono에서 쓰는 글자만 남긴 것이고 SIL Open Font License를 따릅니다([전문](public/fonts-license.txt)).
