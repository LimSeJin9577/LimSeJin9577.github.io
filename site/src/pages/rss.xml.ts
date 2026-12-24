import rss from '@astrojs/rss';
import type { APIRoute } from 'astro';
import { getPublishedPosts } from '../lib/content';
import { site } from '../lib/site';

export const GET: APIRoute = async () =>
  rss({
    title: site.title,
    description: site.description,
    site: site.url,
    customData: '<language>ko</language>',
    items: (await getPublishedPosts()).map((p) => ({
      title: p.data.title,
      description: p.data.description,
      pubDate: p.data.date,
      link: `/posts/${p.id}/`,
      categories: p.data.tags,
    })),
  });
