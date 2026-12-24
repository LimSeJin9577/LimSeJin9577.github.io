import type { APIRoute } from 'astro';
import { getPublishedPosts } from '../lib/content';
import { llmsIndex } from '../lib/machine';
import { profile } from '../lib/profile';

export const GET: APIRoute = async () =>
  new Response(llmsIndex(profile, await getPublishedPosts()), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
