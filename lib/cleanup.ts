import 'server-only';
import { db, getRetentionDays } from './db';
import { deletePhotos } from './storage';
import { SESSION_MS } from './auth';

const BATCH = 500, MAX_BATCHES = 40; // ≤20k photos per run keeps one run well inside a serverless time limit; the next run continues

/** Delete selfies older than the retention setting (attendance rows are kept), plus expired sessions. */
export async function runCleanup() {
  const days = await getRetentionDays();
  const sql = await db();
  let photos = 0;
  if (days > 0) {
    const cutoff = Date.now() - days * 864e5;
    for (let i = 0; i < MAX_BATCHES; i++) {
      const rows = await sql<{ id: number; photo: string }[]>`
        SELECT id, photo FROM hr.punches WHERE photo IS NOT NULL AND ts < ${cutoff} ORDER BY ts LIMIT ${BATCH}`;
      if (!rows.length) break;
      await deletePhotos(rows.map(r => r.photo)); // storage first: a failure here leaves the DB pointing at still-existing files
      await sql`UPDATE hr.punches SET photo = NULL WHERE id = ANY(${rows.map(r => r.id)})`;
      photos += rows.length;
    }
  }
  await sql`DELETE FROM hr.sessions WHERE created < ${Date.now() - SESSION_MS}`;
  await sql`DELETE FROM hr.login_fails WHERE t < ${Date.now() - 864e5}`;
  return { retentionDays: days, photosDeleted: photos };
}
