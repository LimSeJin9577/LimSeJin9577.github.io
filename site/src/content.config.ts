import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const posts = defineCollection({
  loader: glob({ pattern: '*.{md,mdx}', base: './src/content/posts' }),
  schema: z.strictObject({
    title: z.string().min(1).max(80),
    description: z.string().min(1).max(200),
    date: z.coerce.date(),
    updated: z.coerce.date().optional(),
    tags: z.array(z.string().min(1)).default([]),
    draft: z.boolean().default(false),
  }),
});

const labs = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/labs' }),
  schema: z.strictObject({
    title: z.string().min(1).max(80),
    description: z.string().min(1).max(200),
    date: z.coerce.date(),
    /** 임베드 높이(px). 화면이 흔들리지 않도록 미리 정해 둔다. */
    height: z.enum(['short', 'medium', 'tall']).default('medium'),
    draft: z.boolean().default(false),
  }),
});

export const collections = { posts, labs };
