import type { APIRoute } from 'astro';
import { publicProfile } from '../../lib/machine';
import { profile } from '../../lib/profile';

export const GET: APIRoute = async () =>
  new Response(JSON.stringify(publicProfile(profile), null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
