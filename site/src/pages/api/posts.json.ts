import type { APIRoute } from 'astro';
import { getPublishedPosts } from '../../lib/content';
import { postSummary } from '../../lib/machine';

export const GET: APIRoute = async () =>
  new Response(JSON.stringify((await getPublishedPosts()).map(postSummary), null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
