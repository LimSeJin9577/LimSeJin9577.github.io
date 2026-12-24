/**
 * 빌드 결과를 실제 브라우저로 확인한다. 먼저 npm run build 를 실행해 둔다.
 *
 *   npx playwright install chromium   # 처음 한 번
 *   npm run test:browser
 *
 * 이미 있는 크로미움을 쓰려면 CHROMIUM_PATH 에 실행 파일 경로를 넣는다.
 * 사진이 있는 상태는 간단한 그러데이션을 만들어 임시 폴더에 따로 빌드해서 확인한다.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type BrowserContextOptions, type Page } from 'playwright';
import sharp from 'sharp';
import { slots } from '../src/lib/photo-slots.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.avif': 'image/avif', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml',
};
let failures = 0;
const ok = (pass: boolean, message: string) => {
  console.log(`${pass ? 'PASS' : 'FAIL'} ${message}`);
  if (!pass) failures += 1;
};

function serve(dir: string): Promise<{ base: string; server: Server }> {
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent((req.url ?? '/').split('?')[0]!));
    let file = join(dir, path);
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    const found = existsSync(file);
    if (!found) file = join(dir, '404.html');
    res.writeHead(found ? 200 : 404, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  return new Promise((done) => {
    server.listen(0, '127.0.0.1', () => done({ base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server }));
  });
}

interface Visit { page: Page; log: string[]; outside: string[]; status: number }

async function visit(browser: Browser, base: string, path: string, options: BrowserContextOptions = {}, init?: string): Promise<Visit> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
  const page = await context.newPage();
  const log: string[] = [];
  const outside: string[] = [];
  page.on('console', (m) => {
    // 소프트웨어 렌더링에서 화면을 캡처할 때 나는 드라이버 안내는 사이트와 상관없다.
    if (!/GL Driver Message/.test(m.text())) log.push(`${m.type()}: ${m.text()}`);
  });
  page.on('pageerror', (e) => log.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => log.push(`requestfailed: ${r.url()} ${r.failure()?.errorText ?? ''}`));
  page.on('request', (r) => {
    if (!r.url().startsWith(base)) outside.push(r.url());
  });
  await page.addInitScript(`window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));`);
  if (init) await page.addInitScript(init);
  const response = await page.goto(base + path);
  return { page, log, outside, status: response?.status() ?? 0 };
}

const awake = (page: Page) => page.waitForSelector('window-light[data-engine]', { timeout: 20_000 });
const running = (page: Page) => page.$eval('window-light', (e) => e.hasAttribute('data-running'));
const shot = (page: Page) => page.locator('window-light canvas').first().screenshot();

async function everyPage(browser: Browser, base: string, label: string): Promise<void> {
  const paths = ['/', '/about/', '/posts/', '/posts/agent-structure/', '/posts/rust-wasm-hero/', '/posts/agent-readable-site/', '/labs/', '/agents/', '/404.html'];
  const screens: BrowserContextOptions[] = [
    {}, { colorScheme: 'dark' }, { viewport: { width: 768, height: 1024 } },
    { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, { viewport: { width: 360, height: 740 } },
  ];
  for (const options of screens) {
    for (const path of paths) {
      const v = await visit(browser, base, path, options);
      if (path === '/') await awake(v.page);
      await v.page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 600) {
          scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 50));
        }
      });
      await v.page.waitForTimeout(250);
      const state = await v.page.evaluate(() => ({
        csp: (window as unknown as { __csp: string[] }).__csp,
        // isMobile에서는 넘친 만큼 화면이 같이 넓어지므로 기기 폭과 비교한다.
        over: document.documentElement.scrollWidth - screen.width,
        broken: [...document.images].filter((i) => i.offsetParent && i.complete && !i.naturalWidth).length,
        onward: document.querySelectorAll('.onward a').length,
        h1: document.querySelectorAll('h1').length,
      }));
      const width = options.viewport?.width ?? 1440;
      ok(
        !v.log.length && !v.outside.length && !state.csp.length && state.over <= 0 && !state.broken && state.onward === 2 && state.h1 === 1 && v.status === 200,
        `${label} ${width}${options.colorScheme === 'dark' ? ' 저녁' : ''} ${path} 콘솔=${v.log.length} CSP=${state.csp.length} 외부=${v.outside.length} 넘침=${Math.max(state.over, 0)}${v.log.length ? ` ${JSON.stringify(v.log)}` : ''}`,
      );
      await v.page.context().close();
    }
  }
}

async function lobby(browser: Browser, base: string): Promise<void> {
  const v = await visit(browser, base, '/');
  const { page } = v;
  await awake(page);
  ok((await page.getAttribute('window-light', 'data-engine')) === 'wasm', 'WASM 엔진이 켜진다');
  const first = await shot(page);
  await page.waitForTimeout(1500);
  ok(first.length > 20_000 && !first.equals(await shot(page)), '바람이 불면 커튼이 움직인다');

  await page.click('[data-wind]');
  ok((await page.textContent('[data-wind]')) === '바람 들이기', '바람 멈추기 버튼');
  await page.waitForFunction(() => !document.querySelector('window-light')!.hasAttribute('data-running'), null, { timeout: 30_000 });
  const calls = await page.evaluate(() => new Promise<number>((done) => {
    let n = 0;
    const original = window.requestAnimationFrame;
    window.requestAnimationFrame = (f) => { n += 1; return original(f); };
    setTimeout(() => { window.requestAnimationFrame = original; done(n); }, 2000);
  }));
  ok(calls === 0, `멈춘 뒤 2초 동안 그리기 요청 ${calls}번`);

  const still = await shot(page);
  const box = (await page.locator('.pane').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.7);
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.7, { steps: 8 });
  await page.waitForTimeout(300);
  ok((await running(page)) && !still.equals(await shot(page)), '손으로 스치면 천이 밀린다');

  await page.evaluate(() => scrollTo(0, 3000));
  await page.waitForTimeout(500);
  ok(!(await running(page)), '화면 밖에서는 멈춘다');
  await page.evaluate(() => scrollTo(0, 0));

  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const before = await background();
  await page.click('[data-theme-toggle]');
  const after = await background();
  await page.reload();
  ok(before !== after && (await background()) === after, `낮과 저녁이 바뀌고 기억된다 ${before} → ${after}`);

  await awake(page);
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('window-light canvas')!;
    const ext = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    ext.loseContext();
    setTimeout(() => ext.restoreContext(), 300);
  });
  await page.waitForTimeout(1500);
  ok((await shot(page)).length > 20_000 && !v.log.length, `WebGL 컨텍스트를 잃어도 돌아온다 ${JSON.stringify(v.log)}`);
  await page.context().close();

  const calm = await visit(browser, base, '/', { reducedMotion: 'reduce' });
  await awake(calm.page);
  await calm.page.waitForTimeout(400);
  const a = await shot(calm.page);
  await calm.page.waitForTimeout(900);
  ok(a.equals(await shot(calm.page)) && !(await calm.page.isVisible('[data-wind]')), '움직임 줄이기: 창이 가만히 있다');
  await calm.page.context().close();

  const without: [string, string][] = [
    ['WebAssembly 없음', 'delete window.WebAssembly;'],
    ['WebGL2 없음', `const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return t === 'webgl2' ? null : get.call(this, t, ...a); };`],
  ];
  for (const [name, init] of without) {
    const f = await visit(browser, base, '/', {}, init);
    await awake(f.page);
    await f.page.waitForTimeout(2500);
    ok(
      (await f.page.getAttribute('window-light', 'data-engine')) === 'canvas' && (await shot(f.page)).length > 20_000 && f.log.every((l) => l.startsWith('info')),
      `${name}: Canvas 2D로 그린다`,
    );
    await f.page.context().close();
  }

  const plain = await browser.newContext({ javaScriptEnabled: false });
  const p = await plain.newPage();
  await p.goto(`${base}/`);
  ok((await p.isVisible('.pane')) && (await p.isVisible('.directory a')), 'JavaScript 없음: 창과 안내가 보인다');
  await p.goto(`${base}/agents/`);
  ok((await p.locator('[data-reply="0"] li:visible').count()) === 5, 'JavaScript 없음: 첫 질문의 답이 펼쳐져 있다');
  await plain.close();

  const steady = await visit(browser, base, '/');
  const shift = await steady.page.evaluate(() => new Promise<number>((done) => {
    let total = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) total += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
    setTimeout(() => done(total), 5000);
  }));
  ok(shift < 0.05, `첫 화면 레이아웃 이동 ${shift.toFixed(4)}`);
  await steady.page.context().close();
}

async function rooms(browser: Browser, base: string): Promise<void> {
  const { page } = await visit(browser, base, '/agents/');
  await page.focus('[data-ask="1"]');
  await page.keyboard.press('Enter');
  const lit = () => page.locator('[data-reply="1"] li[data-on]').count();
  const early = await lit();
  await page.waitForTimeout(8000);
  ok(early === 1 && (await lit()) === 5, `컨시어지가 한 줄씩 답한다 ${early} → ${await lit()}`);
  ok(((await page.textContent('[data-status]')) ?? '').length > 5, '답은 스크린 리더에도 전해진다');
  await page.context().close();

  const post = await visit(browser, base, '/posts/agent-structure/');
  const progress = () => post.page.evaluate(() => document.querySelector('.progress')!.getBoundingClientRect().width);
  const start = await progress();
  await post.page.evaluate(() => document.querySelectorAll('.step')[2]!.scrollIntoView({ block: 'center' }));
  await post.page.waitForTimeout(400);
  ok((await post.page.locator('.step[data-on] h3').textContent())!.startsWith('검증'), '스크롤에 맞춰 단계가 켜진다');
  await post.page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await post.page.waitForTimeout(400);
  ok(start < 5 && (await progress()) > 1400, '읽은 만큼 위의 선이 자란다');
  const next = await post.page.locator('.onward a').first().getAttribute('href');
  await post.page.locator('.onward a').first().click();
  await post.page.waitForURL(`**${next}`);
  ok(true, `글 끝에서 다음 방으로 넘어간다 (${next})`);
  await post.page.context().close();

  const lab = await visit(browser, base, '/labs/');
  await lab.page.waitForTimeout(800);
  const frame = lab.page.frames().find((f) => f.url().includes('/labs/filings/'))!;
  const jail = await frame.evaluate(async () => {
    const blocked = async (f: () => unknown) => { try { await f(); return false; } catch { return true; } };
    return {
      storage: await blocked(() => localStorage.length),
      network: await blocked(() => fetch('https://example.com/')),
      parent: await blocked(() => parent.document.title),
    };
  });
  ok(jail.storage && jail.network && jail.parent, `랩 격리 ${JSON.stringify(jail)}`);
  await lab.page.context().close();

  const guard = await visit(browser, base, '/');
  const csp = await guard.page.evaluate(() => {
    try { document.createElement('div').innerHTML = '<b>x</b>'; return 'allowed'; } catch { return 'blocked'; }
  });
  ok(csp === 'blocked', `Trusted Types: innerHTML ${csp}`);
  await guard.page.context().close();

  for (const path of ['/llms.txt', '/llms-full.txt', '/posts/agent-structure.md', '/api/profile.json', '/api/posts.json', '/rss.xml', '/sitemap-index.xml']) {
    const res = await fetch(base + path);
    const text = await res.text();
    if (path.endsWith('.json')) JSON.parse(text);
    ok(res.status === 200 && !/TODO|undefined|\[object/.test(text), `${path} ${text.length}자`);
  }
}

/** 모든 자리에 사진이 있을 때. 그림은 임시 폴더에만 만들고 끝나면 지운다. */
async function photos(browser: Browser): Promise<void> {
  const dir = join(root, 'src/generated/test-photos');
  const out = join(root, 'src/generated/test-dist');
  const env = { ...process.env, PHOTOS_DIR: dir, OUT_DIR: out };
  const run = (...args: string[]) => execFileSync(process.execPath, args, { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] });
  try {
    mkdirSync(dir, { recursive: true });
    for (const [i, name] of Object.keys(slots).entries()) {
      const [w, h] = name.startsWith('lobby') ? [2560, 1440] : name === 'og' ? [1200, 630] : ['guestbook', 'concierge'].includes(name) ? [1200, 1500] : [1800, 1013];
      const [a, b] = name === 'lobby-evening' ? ['#120c08', '#6b4526'] : ['#ffffff', `#c9b0${(0x70 + i).toString(16)}`]; // 내용이 같으면 한 파일로 합쳐진다
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`;
      await sharp(Buffer.from(svg)).withExif({ IFD0: { Artist: 'SECRET-EXIF' } }).jpeg({ quality: 90 }).toFile(join(dir, `${name}.jpg`));
    }
    run('scripts/photos.ts');
    run('node_modules/astro/bin/astro.mjs', 'build');
    run('scripts/check-dist.ts');

    const { base, server } = await serve(out);
    await everyPage(browser, base, '사진');
    for (const scheme of ['light', 'dark'] as const) {
      const v = await visit(browser, base, '/', { colorScheme: scheme });
      await awake(v.page);
      const requested = await v.page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('lobby-')));
      const hero = await v.page.evaluate(() => {
        const img = [...document.querySelectorAll<HTMLImageElement>('.lobby-photo img')].find((i) => i.offsetParent)!;
        return { src: img.currentSrc, priority: img.fetchPriority, w: img.getAttribute('width'), h: img.getAttribute('height'), alt: img.alt };
      });
      const wanted = scheme === 'light' ? 'lobby-day' : 'lobby-evening';
      ok(
        requested.length === 1 && hero.src.includes(wanted) && hero.src.endsWith('.avif') && hero.priority === 'high' && Boolean(hero.w && hero.h && hero.alt),
        `사진 로비 ${scheme}: ${wanted} 한 장만 AVIF로 받는다 ${JSON.stringify({ requested: requested.length, ...hero })}`,
      );
      if (process.env['SHOTS']) await v.page.screenshot({ path: join(process.env['SHOTS'], `photos-home-${scheme}.png`) });
      await v.page.context().close();
    }
    if (process.env['SHOTS']) {
      for (const path of ['about', 'agents', 'posts']) {
        const v = await visit(browser, base, `/${path}/`);
        await v.page.waitForTimeout(500);
        await v.page.screenshot({ path: join(process.env['SHOTS'], `photos-${path}.png`) });
        await v.page.context().close();
      }
    }
    const index = await (await fetch(`${base}/about/`)).text();
    const image = /src="([^"]*guestbook[^"]*\.jpg)"/.exec(index)?.[1];
    const bytes = Buffer.from(await (await fetch(base + image)).arrayBuffer());
    ok(Boolean(image) && !bytes.includes('SECRET-EXIF'), '사진에 남은 메타데이터를 지운다');
    server.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
    execFileSync(process.execPath, ['scripts/photos.ts'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
  }
}

if (!existsSync(join(root, 'dist/index.html'))) throw new Error('먼저 npm run build 를 실행하세요');
const executablePath = process.env['CHROMIUM_PATH'];
const browser = await chromium.launch(executablePath ? { executablePath } : {});
try {
  const { base, server } = await serve(join(root, 'dist'));
  await everyPage(browser, base, '기본');
  await lobby(browser, base);
  await rooms(browser, base);
  server.close();
  await photos(browser);
} finally {
  await browser.close();
}
console.log(failures ? `실패 ${failures}개` : '모두 통과');
process.exit(failures ? 1 : 0);
