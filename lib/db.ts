import 'server-only';
import crypto from 'node:crypto';
import postgres from 'postgres';
import { ensureBucket } from './storage';

export const TZ = process.env.APP_TZ || 'Asia/Kuala_Lumpur';

export type Role = 'admin' | 'employee';
export type User = { id: number; emp_no: string; name: string; department: string; role: Role };
export type Punch = {
  id: number; user_id: number; type: 'in' | 'out'; ts: number; day: string;
  lat: number; lng: number; acc: number | null; photo: string | null; emp_no: string; name: string; department: string;
};

export const hash = (pw: string, salt = crypto.randomBytes(16).toString('hex')) =>
  salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex');
export const verify = (pw: string, stored: string) => {
  const [salt, h] = stored.split(':');
  return crypto.timingSafeEqual(Buffer.from(h, 'hex'), crypto.scryptSync(pw, salt, 32));
};
export const randomPassword = () => crypto.randomBytes(6).toString('base64url'); // 8 chars, 48 bits
export const dayOf = (ts: number) => new Date(ts).toLocaleDateString('en-CA', { timeZone: TZ }); // YYYY-MM-DD
export const timeOf = (ts: number) => new Date(ts).toLocaleTimeString('en-GB', { timeZone: TZ });

// Supabase: use the pooler connection string (port 6543, transaction mode) on Vercel; prepare:false is required there.
const g = globalThis as unknown as { __daemaSql?: postgres.Sql; __daemaReady?: Promise<void> };
const client = () => (g.__daemaSql ??= postgres(process.env.DATABASE_URL!, {
  prepare: false,
  max: 3,
  idle_timeout: 20,
  onnotice: () => {},
  // int8 (ids, ms timestamps, counts) as plain numbers — all fit safely in a double
  types: { bigint: { to: 20, from: [20], parse: (x: string) => Number(x), serialize: (x: number) => String(x) } },
}));

const SCHEMA = `
  CREATE SCHEMA IF NOT EXISTS hr;
  CREATE TABLE IF NOT EXISTS hr.users(
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, emp_no text UNIQUE NOT NULL, name text NOT NULL,
    department text NOT NULL DEFAULT '', role text NOT NULL DEFAULT 'employee' CHECK (role IN ('admin','employee')),
    pass text NOT NULL, active boolean NOT NULL DEFAULT true);
  CREATE TABLE IF NOT EXISTS hr.sessions(
    token text PRIMARY KEY, user_id bigint NOT NULL REFERENCES hr.users ON DELETE CASCADE, created bigint NOT NULL);
  CREATE TABLE IF NOT EXISTS hr.punches(
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id bigint NOT NULL REFERENCES hr.users ON DELETE CASCADE,
    type text NOT NULL CHECK (type IN ('in','out')), ts bigint NOT NULL, day text NOT NULL,
    lat double precision, lng double precision, acc double precision, photo text);
  CREATE INDEX IF NOT EXISTS punches_day ON hr.punches(day, user_id);
  CREATE INDEX IF NOT EXISTS punches_photo_ts ON hr.punches(ts) WHERE photo IS NOT NULL;
  CREATE TABLE IF NOT EXISTS hr.settings(key text PRIMARY KEY, value text NOT NULL);
  CREATE TABLE IF NOT EXISTS hr.login_fails(ip text PRIMARY KEY, n int NOT NULL, t bigint NOT NULL);
  -- The app connects as the database owner; RLS with no policies keeps Supabase's public API (anon key) out.
  ALTER TABLE hr.users ENABLE ROW LEVEL SECURITY;
  ALTER TABLE hr.sessions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE hr.punches ENABLE ROW LEVEL SECURITY;
  ALTER TABLE hr.settings ENABLE ROW LEVEL SECURITY;
  ALTER TABLE hr.login_fails ENABLE ROW LEVEL SECURITY;
`;

const installed = async (sql: postgres.Sql | postgres.TransactionSql) => (await sql`SELECT to_regclass('hr.login_fails') IS NOT NULL AS ok`)[0].ok;

async function init() {
  const sql = client();
  // Warm database: skip the DDL. ALTER TABLE takes a table lock even when nothing changes, which would stall live traffic on every cold start.
  if (await installed(sql)) return;
  await sql.begin(async tx => {
    await tx`SELECT pg_advisory_xact_lock(424242)`; // several cold-starting instances may race to create the schema
    if (await installed(tx)) return;
    await tx.unsafe(SCHEMA);
    const pw = process.env.ADMIN_PASSWORD || randomPassword();
    await tx`INSERT INTO hr.users(emp_no, name, role, pass) VALUES ('admin', 'Administrator', 'admin', ${hash(pw)})`;
    await ensureBucket(); // inside the transaction: if it fails, the schema rolls back and the next request retries both
    console.log(`[daema-hr] Created admin account -> ID: admin  password: ${pw}`);
  });
}

/** The SQL client, after the schema, first admin and photo bucket exist (once per instance). */
export async function db() {
  g.__daemaReady ??= init().catch(e => { g.__daemaReady = undefined; throw e; });
  await g.__daemaReady;
  return client();
}

// --- settings ---
export const DEFAULT_RETENTION = Number(process.env.PHOTO_RETENTION_DAYS ?? 90);
export async function getRetentionDays() {
  const sql = await db();
  const [r] = await sql`SELECT value FROM hr.settings WHERE key = 'photo_retention_days'`;
  return r ? Number(r.value) : DEFAULT_RETENTION;
}
export async function setRetentionDays(days: number) {
  const sql = await db();
  await sql`INSERT INTO hr.settings VALUES ('photo_retention_days', ${String(days)})
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
}

// --- shifts ---
const MAX_SHIFT_MS = 16 * 3600e3;
/** The work day an employee's next punch belongs to. A check-in under 16 h old is still open, even across midnight,
 *  so the check-out is filed under the check-in's day; an older one counts as forgotten and a new day starts. */
export async function currentShift(userId: number, now = Date.now()) {
  const sql = await db();
  const [last] = await sql<{ type: string; ts: number; day: string }[]>`
    SELECT type, ts, day FROM hr.punches WHERE user_id = ${userId} ORDER BY ts DESC LIMIT 1`;
  const open = last?.type === 'in' && now - last.ts < MAX_SHIFT_MS;
  return { open, day: open ? last.day : dayOf(now) };
}
