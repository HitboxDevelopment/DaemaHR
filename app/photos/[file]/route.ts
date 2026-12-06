import { apiUser, bad } from '@/lib/auth';
import { signedPhotoUrls } from '@/lib/storage';

// Admin-only: bounce to a short-lived signed URL on Supabase's CDN.
export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const me = await apiUser('admin');
  if (me instanceof Response) return me;
  const { file } = await params;
  if (!/^\d{4}-\d{2}-\d{2}_\d+_\d+\.jpg$/.test(file)) return bad('Not found', 404);
  const [url] = await signedPhotoUrls([file]);
  return url ? Response.redirect(url, 302) : bad('Not found', 404);
}
