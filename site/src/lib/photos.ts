import type { ImageMetadata } from 'astro';
import qualities from '../generated/photos.json';
import type { SlotName } from './photo-slots';

const files = import.meta.glob<{ default: ImageMetadata }>('@photos/*.{jpg,jpeg,png,webp,JPG,JPEG,PNG}', { eager: true });
const bySlot = new Map(
  Object.entries(files).map(([path, module]) => [path.split('/').pop()!.replace(/\.[^.]+$/, ''), module.default]),
);

export interface Photo {
  src: ImageMetadata;
  quality: number;
}

export function photo(slot: SlotName): Photo | null {
  const src = bySlot.get(slot);
  // 화질은 scripts/photos.ts 가 용량 한도에 맞춰 미리 정해 둔다.
  return src ? { src, quality: (qualities as Record<string, number>)[slot] ?? 45 } : null;
}
