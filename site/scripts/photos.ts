/**
 * 사진 폴더를 확인하고, 가장 큰 AVIF가 용량 한도 안에 들어오는 가장 좋은 화질을 찾아 적어 둔다.
 * 사진을 넣는 사람이 압축을 신경 쓰지 않아도 되게 하려는 것이다.
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { PHOTO_FILE, slots, type PhotoSlot } from '../src/lib/photo-slots.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = resolve(root, process.env['PHOTOS_DIR'] ?? 'src/assets/photos');
const names = existsSync(dir) ? readdirSync(dir).filter((f) => !f.startsWith('.') && f !== 'README.md') : [];
const found = new Map<string, string>();
const problems: string[] = [];
for (const file of names) {
  const slot = PHOTO_FILE.exec(file)?.[1];
  if (!slot || !(slot in slots)) {
    problems.push(`"${file}": 쓸 수 있는 이름은 ${Object.keys(slots).join(', ')} 이고 확장자는 jpg, png, webp 입니다`);
  } else if (found.has(slot)) {
    problems.push(`"${file}": 같은 이름의 사진이 둘입니다. 하나만 남겨 주세요`);
  } else found.set(slot, join(dir, file));
}
if (problems.length) throw new Error(`\n\n사진 폴더를 확인해 주세요.\n${problems.map((p) => `  - ${p}`).join('\n')}\n`);

const chosen: Record<string, number> = {};
for (const [name, path] of found) {
  const slot: PhotoSlot = slots[name as keyof typeof slots];
  const { width = 0 } = await sharp(path).metadata();
  if (width < slot.minWidth) console.warn(`[photos] ${name}: 가로 ${width}px 입니다. ${slot.minWidth}px 이상이면 더 선명합니다.`);
  const largest = Math.min(width, slot.widths.at(-1)!);
  let bytes = Infinity;
  for (const quality of [60, 54, 48, 42, 36, 30, 25, 20]) {
    bytes = (await sharp(path).rotate().resize(largest).avif({ quality }).toBuffer()).length;
    chosen[name] = quality;
    if (bytes <= slot.maxBytes * 0.95) break;
  }
  console.log(`[photos] ${name}: 화질 ${chosen[name]}, 가장 큰 판 ${(bytes / 1024).toFixed(0)} KB`);
}
mkdirSync(join(root, 'src/generated'), { recursive: true });
writeFileSync(join(root, 'src/generated/photos.json'), `${JSON.stringify(chosen, null, 2)}\n`);
