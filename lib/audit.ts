import 'server-only';
import { db, getSites, type Punch } from './db';
import { auditPunches } from './hr';
import { signedPhotoUrls } from './storage';

/** Add short-lived signed CDN links for the punches' selfies (one Storage call per 100 photos). */
export async function withPhotoUrls<T extends { photo: string | null }>(punches: T[]) {
  // If Storage is down, fall back to /photos/{file} (signs one per click) instead of failing the whole page.
  const urls = await signedPhotoUrls(punches.flatMap(p => p.photo ?? [])).catch(e => (console.error(e), null));
  let i = 0;
  return punches.map(p => ({ ...p, photo_url: p.photo ? (urls ? urls[i++] : `/photos/${p.photo}`) : null }));
}

/** Add work-site match and data-quality flags to punches sorted by ts. */
export async function annotate<T extends Punch>(punches: T[]) {
  const sql = await db();
  const devices = [...new Set(punches.flatMap(p => p.device ?? []))];
  const users = [...new Set(punches.map(p => p.user_id))];
  const [sites, shared, field] = await Promise.all([
    getSites(),
    devices.length ? sql<{ device: string; users: { id: number; name: string }[] }[]>`
      SELECT p.device, json_agg(DISTINCT jsonb_build_object('id', u.id, 'name', u.name)) users
      FROM hr.punches p JOIN hr.users u ON u.id = p.user_id
      WHERE p.device = ANY(${devices}) GROUP BY p.device HAVING COUNT(DISTINCT p.user_id) > 1` : [],
    users.length ? sql<{ id: number }[]>`SELECT id FROM hr.users WHERE field AND id = ANY(${users})` : [],
  ]);
  return auditPunches(punches, sites, Object.fromEntries(shared.map(s => [s.device, s.users])), new Set(field.map(f => f.id)));
}
