#!/usr/bin/env node
// Local demo of DAEMA HR with made-up staff and two months of attendance.
// Runs its own Postgres in a container and a stand-in for Supabase Storage, so it never touches the real database or photos.
//
//   npm run demo            start (first run builds the app and fills in sample data)
//   npm run demo -- --reset start again from fresh sample data
//   npm run demo -- --stop  remove the demo database container
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import postgres from 'postgres';

const ROOT = path.resolve(import.meta.dirname, '..');
const FILES = path.join(ROOT, '.demo', 'files'); // photos taken during the demo
const DB_PORT = 54340, STORE_PORT = 54341, PORT = Number(process.env.PORT) || 6767;
const CONTAINER = 'daemahr-demo', IMAGE = 'docker.io/library/postgres:17-alpine';
const DB_URL = `postgres://postgres:demo@localhost:${DB_PORT}/postgres`;
const KEY = 'demo-storage-key', BUCKET = 'selfies';
const ADMIN_PW = 'demo-admin-pw', STAFF_PW = 'demo1234';
const args = new Set(process.argv.slice(2));

// ---------- container ----------
const runtime = ['podman', 'docker'].find(c => spawnSync(c, ['--version']).status === 0);
if (!runtime) { console.error('The demo needs Podman or Docker to run its own Postgres. Install one and try again.'); process.exit(1); }
const ctr = (...a) => spawnSync(runtime, a, { encoding: 'utf8' });
if (args.has('--stop') || args.has('--reset')) {
  ctr('rm', '-f', CONTAINER);
  fs.rmSync(path.join(ROOT, '.demo'), { recursive: true, force: true });
  if (args.has('--stop')) { console.log('Demo database removed.'); process.exit(0); }
}
if (ctr('container', 'inspect', CONTAINER).status !== 0) {
  console.log(`Starting a demo Postgres (${IMAGE}) on port ${DB_PORT}…`);
  const r = spawnSync(runtime, ['run', '-d', '--name', CONTAINER, '-e', 'POSTGRES_PASSWORD=demo', '-p', `127.0.0.1:${DB_PORT}:5432`, IMAGE], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(1);
} else ctr('start', CONTAINER);

const sql = postgres(DB_URL, { onnotice() {}, max: 3, types: { bigint: { to: 20, from: [20], parse: Number, serialize: String } } });
for (let i = 0; ; i++) {
  try { await sql`SELECT 1`; break; } catch (e) { if (i > 60) throw e; await new Promise(r => setTimeout(r, 500)); }
}
// what Supabase keeps about stored files; Settings → Photo storage adds up these sizes
await sql`CREATE SCHEMA IF NOT EXISTS storage`;
await sql`CREATE TABLE IF NOT EXISTS storage.objects(bucket_id text, name text PRIMARY KEY, metadata jsonb)`;

// ---------- stand-in for Supabase Storage ----------
fs.mkdirSync(FILES, { recursive: true });
const fileOf = name => path.join(FILES, name.replace(/[^\w.-]/g, '_'));
const names = new Map(); // user id → name, for drawn placeholder photos
const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
async function placeholder(name) {
  // seeded check-ins have no real photo: draw an avatar (or a mock MC slip) instead
  const leave = name.startsWith('leave/');
  const m = /(?:^|\/)(?:\d{4}-\d{2}-\d{2}_)?(\d+)_(\d+)\.jpg$/.exec(name);
  const uid = m ? Number(m[1]) : 0, ts = m ? Number(m[2]) : Date.now();
  if (!names.has(uid)) names.set(uid, (await sql`SELECT name FROM hr.users WHERE id = ${uid}`)[0]?.name ?? 'Staff');
  const who = names.get(uid), when = new Date(ts).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur' });
  if (leave) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400"><rect width="300" height="400" fill="#fffdf6"/>
    <text x="150" y="50" text-anchor="middle" font-family="sans-serif" font-size="20" font-weight="700">KLINIK DEMO</text>
    <text x="150" y="80" text-anchor="middle" font-family="sans-serif" font-size="14">MEDICAL CERTIFICATE · SIJIL CUTI SAKIT</text>
    <line x1="30" y1="100" x2="270" y2="100" stroke="#999"/>
    <text x="30" y="140" font-family="sans-serif" font-size="14">Name: ${esc(who)}</text>
    <text x="30" y="170" font-family="sans-serif" font-size="14">Unfit for duty: 1 day</text>
    <text x="30" y="200" font-family="sans-serif" font-size="14">Date: ${esc(new Date(ts).toLocaleDateString('en-MY'))}</text>
    <text x="150" y="360" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#b00">SAMPLE · DEMO ONLY</text></svg>`;
  const hue = (uid * 47) % 360, initials = who.split(/\s+/).filter(w => /^[A-Z]/.test(w)).slice(0, 2).map(w => w[0]).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 360"><rect width="480" height="360" fill="hsl(${hue},35%,82%)"/>
    <circle cx="240" cy="150" r="80" fill="hsl(${hue},40%,55%)"/>
    <text x="240" y="172" text-anchor="middle" font-family="sans-serif" font-size="60" fill="#fff">${esc(initials)}</text>
    <rect y="326" width="480" height="34" fill="rgba(0,0,0,.5)"/>
    <text x="10" y="349" font-family="sans-serif" font-size="16" fill="#fff">${esc(who)} · ${esc(when)}</text></svg>`;
}
const store = http.createServer(async (req, res) => {
  try {
    const body = await new Promise(ok => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => ok(Buffer.concat(c))); });
    const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname.replace('/storage/v1', ''));
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    const signed = `/object/sign/${BUCKET}/`;
    if (req.method === 'GET' && p.startsWith(signed)) {
      const name = p.slice(signed.length), f = fileOf(name);
      if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); return res.end(fs.readFileSync(f)); }
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return res.end(await placeholder(name));
    }
    if (req.headers.apikey !== KEY) return json(403, { message: 'bad key' });
    if (req.method === 'POST' && p === '/bucket') return json(200, { name: BUCKET });
    if (req.method === 'POST' && p === `/object/sign/${BUCKET}`)
      return json(200, JSON.parse(body).paths.map(n => ({ path: n, signedURL: `${signed}${encodeURIComponent(n)}?token=demo` })));
    if (req.method === 'POST' && p.startsWith(`/object/${BUCKET}/`)) {
      const name = p.slice(`/object/${BUCKET}/`.length);
      fs.writeFileSync(fileOf(name), body);
      await sql`INSERT INTO storage.objects VALUES (${BUCKET}, ${name}, ${JSON.stringify({ size: body.length })}) ON CONFLICT (name) DO NOTHING`;
      return json(200, { Key: p });
    }
    if (req.method === 'DELETE' && p === `/object/${BUCKET}`) {
      const { prefixes } = JSON.parse(body);
      for (const n of prefixes) fs.rmSync(fileOf(n), { force: true });
      await sql`DELETE FROM storage.objects WHERE name = ANY(${prefixes})`;
      return json(200, []);
    }
    json(404, {});
  } catch (e) { console.error(e); res.writeHead(500).end(); }
});
await new Promise((ok, fail) => store.once('error', fail).listen(STORE_PORT, '127.0.0.1', ok)).catch(e => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${STORE_PORT} is in use: the demo is probably already running in another terminal. Stop it there (Ctrl+C) first.` : e.message);
  process.exit(1);
});

// ---------- the app ----------
if (args.has('--build') || !fs.existsSync(path.join(ROOT, '.next', 'BUILD_ID'))) {
  console.log('Building the app (first run only)…');
  if (spawnSync('npx', ['next', 'build'], { cwd: ROOT, stdio: 'inherit' }).status !== 0) process.exit(1);
}
// Every connection setting is set here, so .env.local (the real Supabase) is never used: process env wins over .env files.
const env = {
  ...process.env, NODE_ENV: 'production', DATABASE_URL: DB_URL, SUPABASE_URL: `http://127.0.0.1:${STORE_PORT}`, SUPABASE_SERVICE_ROLE_KEY: KEY,
  PHOTO_BUCKET: BUCKET, ADMIN_PASSWORD: ADMIN_PW, CRON_SECRET: crypto.randomBytes(16).toString('hex'), COOKIE_SECURE: '0',
  APP_URL: `http://localhost:${PORT}`, DEMO: '1',
};
const app = spawn('npx', ['next', 'start', '-p', String(PORT)], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'inherit'] });
process.on('exit', () => app.kill('SIGTERM')); // never leave the app running without this script
await new Promise((ok, fail) => {
  app.stdout.on('data', d => /Ready|started server/i.test(d) && ok());
  app.on('exit', code => fail(new Error(`The app exited (${code}). Is port ${PORT} free? Try PORT=3200 npm run demo`)));
});
// first request creates the schema and the admin account
await fetch(`http://localhost:${PORT}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ emp_no: 'admin', password: ADMIN_PW }) });
if (!(await sql`SELECT 1 FROM hr.users WHERE role = 'employee' LIMIT 1`).length) {
  const { seed } = await import('./demo-data.mjs');
  await seed(sql, STAFF_PW);
}

console.log(`
  DAEMA HR demo is running: http://localhost:${PORT}

  HR admin   admin / ${ADMIN_PW}
  Staff      000101 … 000113 / ${STAFF_PW}   (000102 Lim Wei Jie and 000110 Farah are field staff with checkpoints)

  Sample data only, in a local database. Ctrl+C to stop; "npm run demo -- --reset" for fresh data.
`);
const stop = () => { app.kill('SIGTERM'); store.close(); sql.end({ timeout: 1 }).finally(() => process.exit(0)); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
app.on('exit', () => { store.close(); sql.end({ timeout: 1 }).finally(() => process.exit(0)); });
