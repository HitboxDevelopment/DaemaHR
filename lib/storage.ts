import 'server-only';

// Selfies live in a PRIVATE Supabase Storage bucket (served through Supabase's CDN).
// Admins only ever get short-lived signed URLs; the service-role key never leaves the server.
const BASE = () => `${process.env.SUPABASE_URL}/storage/v1`;
export const BUCKET = process.env.PHOTO_BUCKET || 'selfies';
const SIGNED_URL_TTL = 3600;

async function call(path: string, init: RequestInit = {}) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!process.env.SUPABASE_URL || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set');
  // Legacy service_role keys are JWTs and go in both headers. New `sb_secret_…` keys aren't JWTs: Supabase wants them
  // only in `apikey` and swaps in a service-role token itself.
  const auth: Record<string, string> = key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {};
  return fetch(BASE() + path, { ...init, headers: { ...auth, apikey: key, ...init.headers } });
}
async function ok(r: Response) {
  if (!r.ok) throw new Error(`Storage error ${r.status}: ${await r.text()}`);
  return r;
}

export async function ensureBucket() {
  const r = await call('/bucket', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false, file_size_limit: 2 * 1024 * 1024, allowed_mime_types: ['image/jpeg'] }),
  });
  if (!r.ok && !/already exists|Duplicate/i.test(await r.text())) throw new Error(`Could not create storage bucket "${BUCKET}" (${r.status})`);
}

export async function uploadPhoto(name: string, jpeg: Buffer) {
  await ok(await call(`/object/${BUCKET}/${name}`, {
    method: 'POST', body: new Uint8Array(jpeg),
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=31536000', 'x-upsert': 'false' },
  }));
}

/** Signed CDN links for many photos in one request (same order as `names`). */
export async function signedPhotoUrls(names: string[]): Promise<(string | null)[]> {
  const urls: (string | null)[] = [];
  for (let i = 0; i < names.length; i += 100) { // keep each request small; reports can cover hundreds of photos
    const r = await ok(await call(`/object/sign/${BUCKET}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: SIGNED_URL_TTL, paths: names.slice(i, i + 100) }),
    }));
    const out: { signedURL: string | null }[] = await r.json();
    urls.push(...out.map(o => o.signedURL ? BASE() + o.signedURL : null));
  }
  return urls;
}

export async function deletePhotos(names: string[]) {
  if (names.length) await ok(await call(`/object/${BUCKET}`, {
    method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: names }),
  }));
}
