import 'server-only';
import { db, getRetentionDays, getAttendanceDays } from './db';
import { deletePhotos } from './storage';
import { SESSION_MS } from './auth';

const BATCH = 500, MAX_BATCHES = 40; // ≤20k photos per run keeps one run well inside a serverless time limit; the next run continues

/** Delete selfies and attendance records older than their retention settings, plus expired sessions. */
export async function runCleanup() {
  const [days, attendanceDays] = await Promise.all([getRetentionDays(), getAttendanceDays()]);
  const sql = await db();
  let photos = 0, punches = 0;
  if (attendanceDays > 0) {
    const cutoff = Date.now() - attendanceDays * 864e5;
    for (let i = 0; i < MAX_BATCHES; i++) {
      const rows = await sql<{ id: number; photo: string | null }[]>`
        SELECT id, photo FROM hr.punches WHERE ts < ${cutoff} ORDER BY ts LIMIT ${BATCH}`;
      if (!rows.length) break;
      const files = rows.flatMap(r => r.photo ?? []);
      if (files.length) await deletePhotos(files); // storage first, or a failure would orphan files no row points at
      await sql`DELETE FROM hr.punches WHERE id = ANY(${rows.map(r => r.id)})`;
      photos += files.length; punches += rows.length;
    }
  }
  if (attendanceDays > 0) { // leave records follow the attendance retention
    const cutoff = new Date(Date.now() - attendanceDays * 864e5).toISOString().slice(0, 10);
    const rows = await sql<{ id: number; attachment: string | null }[]>`SELECT id, attachment FROM hr.leaves WHERE end_day < ${cutoff} LIMIT ${BATCH * MAX_BATCHES}`;
    const files = rows.flatMap(r => r.attachment ?? []);
    for (let i = 0; i < files.length; i += BATCH) await deletePhotos(files.slice(i, i + BATCH));
    if (rows.length) await sql`DELETE FROM hr.leaves WHERE id = ANY(${rows.map(r => r.id)})`;
  }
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
  return { retentionDays: days, attendanceDays, photosDeleted: photos, punchesDeleted: punches };
}
