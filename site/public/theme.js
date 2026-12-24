// 첫 화면이 그려지기 전에 테마를 정한다. 그래서 이 파일만 defer 없이 <head>에서 부른다.
(() => {
  try {
    const t = localStorage.getItem('theme');
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  } catch {
    // 저장소를 막아둔 브라우저에서는 시스템 설정을 따른다.
  }
})();
