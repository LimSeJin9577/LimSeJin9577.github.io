/**
 * engine/ 크레이트를 WebAssembly로 빌드해서 src/generated/engine 에 넣는다.
 *
 * Rust가 없는 컴퓨터에서도 글을 쓰고 미리 볼 수 있어야 하므로, 도구가 없으면 빈 껍데기를 만들고
 * 화면은 Canvas 2D 구현으로 돌아간다. CI에서는 그렇게 넘어가지 않고 실패한다.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const bench = process.argv.includes('--bench');
const out = `${root}src/generated/${bench ? 'engine-bench' : 'engine'}`;
const required = Boolean(process.env['CI']);

// 패닉 메시지에 빌드한 컴퓨터의 홈 디렉터리 경로가 남지 않게 한다.
const cargoHome = process.env['CARGO_HOME'] ?? `${homedir()}/.cargo`;
const env = { ...process.env, RUSTFLAGS: `--remap-path-prefix=${cargoHome}=cargo --remap-path-prefix=${root}=site` };

const run = (cmd: string, args: string[], cwd = root) =>
  execFileSync(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });

const wanted = /^wasm-bindgen = "=(.+)"$/m.exec(readFileSync(`${root}engine/Cargo.toml`, 'utf8'))?.[1];
if (!wanted) throw new Error('engine/Cargo.toml 에서 wasm-bindgen 버전을 찾지 못했습니다');

function missingTool(): string | null {
  try {
    run('cargo', ['--version'], `${root}engine`);
  } catch {
    return 'Rust(cargo)가 없습니다. https://rustup.rs 에서 설치하세요.';
  }
  const install = `cargo install wasm-bindgen-cli --version ${wanted} --locked`;
  try {
    const version = run('wasm-bindgen', ['--version']).trim().split(' ')[1];
    return version === wanted ? null : `wasm-bindgen ${version} 대신 ${wanted} 가 필요합니다. ${install}`;
  } catch {
    return `wasm-bindgen 이 없습니다. ${install}`;
  }
}

mkdirSync(out, { recursive: true });
const missing = missingTool();
if (missing) {
  if (required || bench) throw new Error(missing);
  console.warn(`[engine] ${missing}\n[engine] 이번 빌드는 Rust 엔진 없이 Canvas 2D로 돕니다.`);
  writeFileSync(`${out}/engine.js`, `export class Engine {}\nexport default () => Promise.reject(new Error('engine was not built'));\n`);
  writeFileSync(`${out}/engine.d.ts`, `export class Engine {}\nexport default function init(): Promise<unknown>;\n`);
} else {
  const target = 'wasm32-unknown-unknown';
  run('cargo', ['build', '--release', '--locked', '--target', target, ...(bench ? ['--features', 'bench'] : [])], `${root}engine`);
  run('wasm-bindgen', [
    '--target', bench ? 'nodejs' : 'web', '--out-dir', out, '--out-name', 'engine',
    `${root}engine/target/${target}/release/engine.wasm`,
  ]);
  const wasm = `${out}/engine_bg.wasm`;
  run(process.execPath, [
    `${root}node_modules/binaryen/bin/wasm-opt`, '-O3', '--strip-debug', '--strip-producers', wasm, '-o', `${wasm}.opt`,
  ]);
  renameSync(`${wasm}.opt`, wasm);
  if (bench) writeFileSync(`${out}/package.json`, '{"type":"commonjs"}\n');
  console.log(`[engine] ${(readFileSync(wasm).length / 1024).toFixed(1)} KB`);
}
