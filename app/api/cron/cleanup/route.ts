import crypto from 'node:crypto';
import { runCleanup } from '@/lib/cleanup';

// Called daily by Vercel Cron (vercel.json). Vercel sends `Authorization: Bearer $CRON_SECRET` automatically.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const got = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  if (!secret || got.length !== want.length || !crypto.timingSafeEqual(got, want)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  return Response.json(await runCleanup());
}
