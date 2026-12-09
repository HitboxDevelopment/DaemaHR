import 'server-only';
import crypto from 'node:crypto';
import postgres from 'postgres';
import { ensureBucket } from './storage';
import { DEFAULT_RULES, DEFAULT_LEAVE_TYPES, type LeaveType, type PunchType, type Site, type WorkRules } from './hr';

export const TZ = process.env.APP_TZ || 'Asia/Kuala_Lumpur';

export type Role = 'admin' | 'employee';
export type User = { id: number; emp_no: string; name: string; department: string; role: Role; field: boolean; must_change_pw: boolean };
export type Punch = {
  id: number; user_id: number; type: PunchType; ts: number; day: string; place?: string | null; note?: string | null;
  lat: number; lng: number; acc: number | null; photo: string | null; ua: string | null; ip: string | null; device: string | null; gps_age: number | null;
  emp_no: string; name: string; department: string;
};

export const hash = (pw: string, salt = crypto.randomBytes(16).toString('hex')) =>
  salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex');
export const verify = (pw: string, stored: string) => {
  const [salt, h] = stored.split(':');
  return crypto.timingSafeEqual(Buffer.from(h, 'hex'), crypto.scryptSync(pw, salt, 32));
};
// No look-alikes (0/o, 1/l/i) so it can be read out or typed on a phone: 31 symbols, 12 picked = ~59 bits, e.g. "k7mx-p3wq-9tna"
const PW_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
export const randomPassword = () =>
  Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => PW_CHARS[crypto.randomInt(PW_CHARS.length)]).join('')).join('-');
export const dayOf = (ts: number) => new Date(ts).toLocaleDateString('en-CA', { timeZone: TZ }); // YYYY-MM-DD
export const timeOf = (ts: number) => new Date(ts).toLocaleTimeString('en-GB', { timeZone: TZ });

// Supabase: use the pooler connection string (port 6543, transaction mode) on Vercel; prepare:false is required there.
const g = globalThis as unknown as { __daemaSql?: postgres.Sql; __daemaReady?: Promise<void> };
const client = () => (g.__daemaSql ??= postgres(process.env.DATABASE_URL!, {
  prepare: false,
  max: 3,
  max_pipeline: 1,   // Supabase's pooler (Supavisor, port 6543) hangs on pipelined queries in transaction mode
  query_timeout: 20, // seconds: a stalled pooler rejects the query instead of hanging the request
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
  CREATE INDEX IF NOT EXISTS punches_user_ts ON hr.punches(user_id, ts); -- latest punch per employee (currentShift); also covers the FK
  CREATE INDEX IF NOT EXISTS punches_photo_ts ON hr.punches(ts) WHERE photo IS NOT NULL;
  CREATE TABLE IF NOT EXISTS hr.settings(key text PRIMARY KEY, value text NOT NULL);
  CREATE TABLE IF NOT EXISTS hr.login_fails(ip text PRIMARY KEY, n int NOT NULL, t bigint NOT NULL);
  -- v2: device, network and GPS freshness of each punch, for reports and data-quality flags
  ALTER TABLE hr.punches ADD COLUMN IF NOT EXISTS ua text;
  ALTER TABLE hr.punches ADD COLUMN IF NOT EXISTS ip text;
  ALTER TABLE hr.punches ADD COLUMN IF NOT EXISTS device text;  -- random id kept on the phone: spots one phone used by several people
  ALTER TABLE hr.punches ADD COLUMN IF NOT EXISTS gps_age int;   -- seconds between the GPS fix and the punch
  ALTER TABLE hr.users ADD COLUMN IF NOT EXISTS notice_version text; -- privacy notice the employee acknowledged (PDPA s.7)
  ALTER TABLE hr.users ADD COLUMN IF NOT EXISTS notice_at bigint;
  CREATE INDEX IF NOT EXISTS punches_device ON hr.punches(device) WHERE device IS NOT NULL;
  -- v4: when each employee was added, so reports don't mark them Absent before they joined (existing staff: first punch)
  ALTER TABLE hr.users ADD COLUMN IF NOT EXISTS created bigint DEFAULT (extract(epoch from now()) * 1000)::bigint;
  UPDATE hr.users u SET created = p.first FROM (SELECT user_id, MIN(ts) first FROM hr.punches GROUP BY user_id) p
    WHERE p.user_id = u.id AND p.first < u.created;
  -- The app connects as the database owner; RLS with no policies keeps Supabase's public API (anon key) out.
  -- v5: leave applications; HR approves or rejects
  CREATE TABLE IF NOT EXISTS hr.leaves(
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id bigint NOT NULL REFERENCES hr.users ON DELETE CASCADE,
    type text NOT NULL, start_day text NOT NULL, end_day text NOT NULL, half text CHECK (half IN ('am','pm')),
    days numeric(5,1) NOT NULL, reason text NOT NULL DEFAULT '', attachment text,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
    created bigint NOT NULL, decided_by bigint REFERENCES hr.users ON DELETE SET NULL, decided_at bigint, note text);
  CREATE INDEX IF NOT EXISTS leaves_user ON hr.leaves(user_id, start_day);
  CREATE INDEX IF NOT EXISTS leaves_pending ON hr.leaves(created) WHERE status = 'pending';
  CREATE INDEX IF NOT EXISTS leaves_decided_by ON hr.leaves(decided_by);
  ALTER TABLE hr.leaves ENABLE ROW LEVEL SECURITY;
  -- v6: field staff (sales etc.) log checkpoints (shops, customers) between check-in and check-out; they don't count as hours
  ALTER TABLE hr.users ADD COLUMN IF NOT EXISTS field boolean NOT NULL DEFAULT false;
  ALTER TABLE hr.punches DROP CONSTRAINT IF EXISTS punches_type_check;
  ALTER TABLE hr.punches ADD CONSTRAINT punches_type_check CHECK (type IN ('in','out','checkpoint'));
  ALTER TABLE hr.punches ADD COLUMN IF NOT EXISTS place text;
  ALTER TABLE hr.punches ADD COLUMN IF NOT EXISTS note text;
  -- v7: password set by HR (new, imported, reset): the employee must choose their own before using the app
  ALTER TABLE hr.users ADD COLUMN IF NOT EXISTS must_change_pw boolean NOT NULL DEFAULT false;
  -- v8: per-employee leave days per year, by type code ({"AL": 16}); types not listed use the company default
  ALTER TABLE hr.users ADD COLUMN IF NOT EXISTS leave_quota jsonb NOT NULL DEFAULT '{}';
  ALTER TABLE hr.users ENABLE ROW LEVEL SECURITY;
  ALTER TABLE hr.sessions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE hr.punches ENABLE ROW LEVEL SECURITY;
  ALTER TABLE hr.settings ENABLE ROW LEVEL SECURITY;
  ALTER TABLE hr.login_fails ENABLE ROW LEVEL SECURITY;
`;

// Bump when SCHEMA changes: every statement in it is idempotent, so an older database is brought up to date by re-running it once.
const SCHEMA_VERSION = '8';
type Q = postgres.Sql | postgres.TransactionSql;
const schemaVersion = async (sql: Q) => (await sql`SELECT to_regclass('hr.settings') IS NOT NULL AS ok`)[0].ok
  ? (await sql`SELECT value FROM hr.settings WHERE key = 'schema_version'`)[0]?.value ?? '1'
  : null;

async function init() {
  const sql = client();
  // Up-to-date database: one cheap read and no DDL. ALTER TABLE locks a table even when nothing changes, which would stall live traffic on every cold start.
  if (await schemaVersion(sql) === SCHEMA_VERSION) return;
  await sql.begin(async tx => {
    await tx`SELECT pg_advisory_xact_lock(424242)`; // several cold-starting instances may race to migrate
    if (await schemaVersion(tx) === SCHEMA_VERSION) return;
    await tx.unsafe(SCHEMA);
    if (!(await tx`SELECT 1 FROM hr.users WHERE role = 'admin'`).length) {
      // From the environment only: a generated password would have to be logged, and logs are no place for credentials.
      const pw = process.env.ADMIN_PASSWORD ?? '';
      if (pw.length < 10) throw new Error('Set ADMIN_PASSWORD (at least 10 characters) to create the first admin account');
      await tx`INSERT INTO hr.users(emp_no, name, role, pass) VALUES ('admin', 'Administrator', 'admin', ${hash(pw)})`;
    }
    await ensureBucket(); // inside the transaction: if it fails, everything rolls back and the next request retries
    await tx`INSERT INTO hr.settings VALUES ('schema_version', ${SCHEMA_VERSION}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
  });
}

/** The SQL client, after the schema, first admin and photo bucket exist (once per instance). */
export async function db() {
  g.__daemaReady ??= init().catch(e => { g.__daemaReady = undefined; throw e; });
  await g.__daemaReady;
  return client();
}

// --- settings ---
async function getSetting(key: string) {
  const sql = await db();
  return (await sql`SELECT value FROM hr.settings WHERE key = ${key}`)[0]?.value as string | undefined;
}
async function setSetting(key: string, value: string) {
  const sql = await db();
  await sql`INSERT INTO hr.settings VALUES (${key}, ${value}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
}
export const DEFAULT_RETENTION = Number(process.env.PHOTO_RETENTION_DAYS ?? 90);
export const getRetentionDays = async () => Number((await getSetting('photo_retention_days')) ?? DEFAULT_RETENTION);
export const setRetentionDays = (days: number) => setSetting('photo_retention_days', String(days));
/** Days to keep attendance records (times, hours, locations) before deleting them; 0 = keep forever. Set by HR. */
export const getAttendanceDays = async () => Number((await getSetting('attendance_retention_days')) ?? 0);
export const setAttendanceDays = (days: number) => setSetting('attendance_retention_days', String(days));
export const MIN_ATTENDANCE_DAYS = 365; // floor so a typo can't wipe payroll history; HR picks anything longer
/** Work sites (geofences) that check-ins are matched against. */
export const getSites = async (): Promise<Site[]> => JSON.parse((await getSetting('sites')) ?? '[]');
export const setSites = (sites: Site[]) => setSetting('sites', JSON.stringify(sites));
/** Work start, break, working days and holidays: drive Absent, Late and Actual in the transactions report. */
export const getWorkRules = async (): Promise<WorkRules> => ({ ...DEFAULT_RULES, ...JSON.parse((await getSetting('work_rules')) ?? '{}') });
export const setWorkRules = (r: WorkRules) => setSetting('work_rules', JSON.stringify(r));
export const getLeaveTypes = async (): Promise<LeaveType[]> => JSON.parse((await getSetting('leave_types')) ?? 'null') ?? DEFAULT_LEAVE_TYPES;
export const setLeaveTypes = (t: LeaveType[]) => setSetting('leave_types', JSON.stringify(t));

// --- shifts ---
const MAX_SHIFT_MS = 16 * 3600e3;
/** The work day an employee's next punch belongs to. A check-in under 16 h old is still open, even across midnight,
 *  so the check-out is filed under the check-in's day; an older one counts as forgotten and a new day starts. */
export async function currentShift(userId: number, now = Date.now()) {
  const sql = await db();
  const [last] = await sql<{ type: string; ts: number; day: string }[]>`
    SELECT type, ts, day FROM hr.punches WHERE user_id = ${userId} AND type <> 'checkpoint' ORDER BY ts DESC LIMIT 1`;
  const open = last?.type === 'in' && now - last.ts < MAX_SHIFT_MS;
  return { open, day: open ? last.day : dayOf(now), last };
}
