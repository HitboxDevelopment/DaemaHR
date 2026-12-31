// Self-check: `npm run build && TEST_DATABASE_URL=postgres://... npm test`.
// Unit-tests the HR helpers, then boots `next start` against a scratch Postgres (schema `hr` is dropped first!)
// and a fake Supabase Storage server, and walks the real API as admin, employee and cron.
import assert from 'node:assert';
import http from 'node:http';
import { spawn } from 'node:child_process';
import postgres from 'postgres';
import { summarize, parseCSV, toCSV, matchSite, auditPunches, cleanSites, deviceLabel, distanceM, NOTICE_VERSION,
  attendanceTransactions, cleanWorkRules, checkinId, parseCheckinId, DEFAULT_RULES,
  leaveDays, cleanLeaveTypes, leaveId, parseLeaveId, parseHolidayFeed, cameraProblem } from './lib/hr.ts';

assert.deepStrictEqual(parseCSV('a,b\r\n"x, ""y""",z\n'), [['a', 'b'], ['x, "y"', 'z']]);
assert.strictEqual(toCSV([['=cmd()']]), "﻿'=cmd()");
const s = summarize([
  { user_id: 1, day: 'd', type: 'in', ts: 0 }, { user_id: 1, day: 'd', type: 'out', ts: 3600e3 },
  { user_id: 1, day: 'd', type: 'in', ts: 4 * 3600e3 }, { user_id: 1, day: 'd', type: 'out', ts: 5.5 * 3600e3 },
  { user_id: 2, day: 'd', type: 'in', ts: 0 }]);
assert.strictEqual(s[0].hours, 2.5);
assert.strictEqual(s[1].status, 'Not checked out');
{ // holiday import: national + this state's, no observances, tentative marked, same-day names merged, long lines unfolded
  const ev = (date, summary, desc) => `BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:${date}\r\nDESCRIPTION:${desc}\r\nSUMMARY:${summary}\r\nEND:VEVENT\r\n`;
  const ics = 'BEGIN:VCALENDAR\r\n' + ev('20270101', "New Year's Day (regional holiday)", 'Public holiday in Malacca\\, Penang\\, Sel\r\n angor\\, Kuala Lumpur')
    + ev('20270201', 'Federal Territory Day (regional holiday)', 'Public holiday in Kuala Lumpur\\, Labuan\\, Putrajaya')
    + ev('20270201', 'Thaipusam (regional holiday)', 'Public holiday in Selangor\\, Kuala Lumpur')
    + ev('20270214', "Valentine's Day", 'Observance\\nTo hide observances')
    + ev('20270310', 'Hari Raya Puasa (tentative)', 'Public holiday\\nDate is tentative and may change.')
    + ev('20260501', 'Labour Day', 'Public holiday') + 'END:VCALENDAR';
  assert.deepStrictEqual(parseHolidayFeed(ics, 2027, 'Selangor'), [
    { date: '2027-01-01', name: "New Year's Day", tentative: false }, { date: '2027-02-01', name: 'Thaipusam', tentative: false },
    { date: '2027-03-10', name: 'Hari Raya Puasa', tentative: true }]);
  assert.deepStrictEqual(parseHolidayFeed(ics, 2027, 'Kuala Lumpur').map(h => h.name), ["New Year's Day", 'Federal Territory Day / Thaipusam', 'Hari Raya Puasa']);
  assert.deepStrictEqual(parseHolidayFeed(ics, 2027, 'Sabah').map(h => h.date), ['2027-03-10']);
}
assert.deepStrictEqual(summarize([{ user_id: 1, day: 'd', type: 'in', ts: 0 }, { user_id: 1, day: 'd', type: 'checkpoint', ts: 1800e3 },
  { user_id: 1, day: 'd', type: 'out', ts: 3600e3 }]).map(x => [x.hours, x.status]), [[1, 'Complete']], 'checkpoints do not break a shift');

// sites + data-quality flags
const HQ = { name: 'HQ', lat: 3.1, lng: 101.6, radius: 150 };
assert.ok(Math.abs(distanceM(3.1, 101.6, 3.1, 101.601) - 111) < 2, 'haversine ~111 m per 0.001° at the equator');
assert.deepStrictEqual(matchSite(3.1, 101.6005, [HQ]), { name: 'HQ', distance: 56, inside: true });
assert.strictEqual(matchSite(3.25, 101.45, [HQ]).inside, false);
assert.strictEqual(matchSite(3.1, 101.6, []), null);
assert.strictEqual(typeof cleanSites([{ name: 'X', lat: 99, lng: 0, radius: 100 }]), 'string');
assert.strictEqual(typeof cleanSites([{ name: 'X', lat: 3, lng: 101, radius: 5 }]), 'string');
assert.deepStrictEqual(cleanSites([{ name: ' HQ ', lat: '3.1', lng: '101.6', radius: '150.4' }]), [{ ...HQ, radius: 150 }]);
assert.strictEqual(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1'), 'iPhone · Safari');
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile Safari/604.1', PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36';
const bp = { user_id: 1, day: 'd', lat: 3.1, lng: 101.6, acc: 10, ua: IPHONE, device: 'dev-a', gps_age: 2 };
const codes = ps => auditPunches(ps, [HQ], { 'dev-a': [{ id: 1, name: 'Ali' }, { id: 2, name: 'Mei' }] }).map(p => p.flags.map(f => f.code).sort());
assert.deepStrictEqual(codes([{ ...bp, id: 1, type: 'in', ts: 0, user_id: 3, device: 'dev-b' }]), [[]], 'clean punch has no flags');
assert.deepStrictEqual(codes([
  { ...bp, id: 1, type: 'in', ts: 0, ua: PC, acc: 4000, lat: 3.25, lng: 101.45 },  // laptop geolocated to Puncak Alam
  { ...bp, id: 2, type: 'out', ts: 120e3 },                                         // 2 min later, back at HQ
]), [['desktop', 'gps', 'offsite', 'shared'], ['shared', 'short', 'travel']]);
assert.deepStrictEqual(codes([{ ...bp, id: 1, type: 'in', ts: 0, acc: 0, gps_age: 600, device: null }]), [['fake', 'stale']]);
{ // field staff: no off-site flag anywhere; a checkpoint between in and out doesn't hide a 2-minute shift
  const far = { ...bp, user_id: 9, device: 'dev-f', lat: 3.25, lng: 101.45 };
  const f = auditPunches([{ ...far, id: 1, type: 'in', ts: 0 }, { ...far, id: 2, type: 'checkpoint', ts: 60e3 }, { ...far, id: 3, type: 'out', ts: 120e3 }], [HQ], {}, new Set([9]));
  assert.deepStrictEqual(f.map(p => p.flags.map(x => x.code)), [[], [], ['short']]);
  assert.strictEqual(f[1].site, null);
}

// check-in IDs and the monthly Attendance Transactions sheet
assert.strictEqual(checkinId(123), 'CHK-000123');
assert.match(cameraProblem('NotAllowedError'), /blocked/);
assert.match(cameraProblem('AbortError'), /could not start \(AbortError\)/);
assert.deepStrictEqual(['CHK-000123', 'chk123', ' 123 ', 'CHK-x', '2026-11-03'].map(parseCheckinId), [123, 123, 123, null, null]);
assert.strictEqual(typeof cleanWorkRules({ ...DEFAULT_RULES, start: '25:00' }), 'string');
assert.strictEqual(typeof cleanWorkRules({ ...DEFAULT_RULES, workDays: [] }), 'string');
assert.strictEqual(typeof cleanWorkRules({ ...DEFAULT_RULES, holidays: [{ date: '2026-02-30x', name: 'x' }] }), 'string');
assert.strictEqual(typeof cleanWorkRules({ ...DEFAULT_RULES, start: '18:00', end: '09:00' }), 'string', 'no overnight shifts');
assert.deepStrictEqual(cleanWorkRules({ start: '08:30', end: '17:30', breakMin: '60', otAfter: '30', workDays: [5, 1, '2', 1, 9], holidays: [{ date: '2026-11-04', name: '' }] }),
  { start: '08:30', end: '17:30', breakMin: 60, otAfter: 30, workDays: [1, 2, 5], holidays: [{ date: '2026-11-04', name: 'Public holiday' }] });
{
  const at = (d, hm) => Date.parse(`${d}T${hm}:00Z`);
  const P = (day, type, hm) => ({ user_id: 1, day, type, ts: at(day, hm) });
  const rules = { start: '08:30', end: '17:30', breakMin: 60, otAfter: 0, workDays: [1, 2, 3, 4, 5], holidays: [{ date: '2026-11-04', name: 'Deepavali' }] };
  const run = created => attendanceTransactions([{ id: 1, emp_no: 'D1', name: 'Ali', department: '', created }], [
    P('2026-11-02', 'in', '08:40'), P('2026-11-02', 'out', '17:40'),  // Mon: 10 min late, 10 min OT, 9 h minus 1 h break
    P('2026-11-05', 'in', '08:00'),                                    // Thu: still checked in
    P('2026-11-07', 'in', '09:00'), P('2026-11-07', 'out', '10:00'),  // Sat: rest day, never late
  ], '2026-11-02', '2026-11-08', '2026-11-07', rules, 'UTC')[0];
  const g = run(null);
  assert.deepStrictEqual(g.rows.map(r => [r.date.slice(8), r.status, r.actualMin, r.lateHours, r.otMin, r.remark]), [
    ['07', 'Present', 0, 0, 0, 'Rest day'], ['06', 'Absent', null, 0, 0, ''], ['05', 'IN', null, 0, 0, ''],
    ['03', 'Absent', null, 0, 0, ''], ['02', 'Present', 480, 0.17, 10, '']], 'newest first; holiday and future days skipped');
  assert.deepStrictEqual(g.total, { present: 3, absent: 2, leave: 0, actualMin: 480, lateHours: 0.17, otMin: 10 });
  // rest day: every minute is OT; a threshold drops short OT
  const sat = rs => attendanceTransactions([{ id: 1, emp_no: 'D1', name: 'Ali', department: '', created: null }],
    [P('2026-11-07', 'in', '09:00'), P('2026-11-07', 'out', '11:30'), P('2026-11-02', 'in', '08:00'), P('2026-11-02', 'out', '17:50')],
    '2026-11-02', '2026-11-07', '2026-11-08', { ...rules, breakMin: 0, ...rs }, 'UTC')[0].rows.filter(r => r.status === 'Present').map(r => r.otMin);
  assert.deepStrictEqual(sat({}), [150, 20]);
  assert.deepStrictEqual(sat({ otAfter: 30 }), [150, 0]);
  const lv = attendanceTransactions([{ id: 1, emp_no: 'D1', name: 'Ali', department: '', created: null }], [P('2026-11-02', 'in', '08:00'), P('2026-11-02', 'out', '13:00')],
    '2026-11-02', '2026-11-06', '2026-11-04', rules, 'UTC', [
      { user_id: 1, type: 'AL', start_day: '2026-11-02', end_day: '2026-11-02', half: 'pm' },
      { user_id: 1, type: 'MC', start_day: '2026-11-03', end_day: '2026-11-06', half: null }])[0];
  assert.deepStrictEqual(lv.rows.map(r => [r.date.slice(8), r.status, r.remark]), [
    ['06', 'Absent', 'MC'], ['05', 'Absent', 'MC'], ['03', 'Absent', 'MC'], ['02', 'Present', 'AL (½ PM)']], 'approved leave fills Remark, even ahead of today');
  assert.deepStrictEqual([lv.total.absent, lv.total.leave], [0, 3.5], 'leave is not counted as absence');
  assert.deepStrictEqual(run(at('2026-11-05', '00:00')).rows.filter(r => r.status === 'Absent').map(r => r.date), ['2026-11-06'], 'not absent before joining');
}

// leave
const R5 = { ...DEFAULT_RULES, holidays: [{ date: '2026-11-04', name: 'x' }] };
assert.deepStrictEqual([leaveDays('2026-11-02', '2026-11-08', null, R5), leaveDays('2026-11-07', '2026-11-08', null, R5), leaveDays('2026-11-02', '2026-11-02', 'am', R5)], [4, 0, 0.5]);
assert.deepStrictEqual([leaveId(7), parseLeaveId('lv-000007'), parseLeaveId('LV7'), parseLeaveId('CHK-7')], ['LV-000007', 7, 7, null]);
assert.strictEqual(typeof cleanLeaveTypes([{ code: 'AL', name: 'A', days: 1 }, { code: 'al', name: 'B', days: 1 }]), 'string', 'duplicate codes');
assert.strictEqual(typeof cleanLeaveTypes([{ code: 'A1', name: 'A', days: 1 }]), 'string');
assert.deepStrictEqual(cleanLeaveTypes([{ code: ' ml ', name: ' Maternity ', days: '98', doc: 1 }]), [{ code: 'ML', name: 'Maternity', days: 98, doc: true }]);

const DATABASE_URL = process.env.TEST_DATABASE_URL;
assert.ok(DATABASE_URL, 'Set TEST_DATABASE_URL to a scratch Postgres');
const pg = postgres(DATABASE_URL, { onnotice: () => {} });
await pg`DROP SCHEMA IF EXISTS hr CASCADE`;

// Fake Supabase Storage: just the endpoints lib/storage.ts uses.
const objects = new Map(), KEY = 'sb_secret_test';
const storage = http.createServer(async (req, res) => {
  const body = await new Promise(ok => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => ok(Buffer.concat(c))); });
  const u = new URL(req.url, 'http://x'), p = u.pathname.replace('/storage/v1', '');
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (req.method === 'GET' && p.startsWith('/object/sign/selfies/')) {
    const name = p.slice('/object/sign/selfies/'.length);
    return u.searchParams.get('token') === 'ok' && objects.has(name) ? (res.writeHead(200, { 'Content-Type': 'image/jpeg' }), res.end(objects.get(name))) : send(400, {});
  }
  if (req.headers.apikey !== KEY || req.headers.authorization) return send(403, { message: 'bad key' }); // new-style secret key: apikey only
  if (req.method === 'POST' && p === '/bucket') return send(200, { name: 'selfies' });
  if (req.method === 'POST' && p === '/object/sign/selfies')
    return send(200, JSON.parse(body).paths.map(n => ({ path: n, signedURL: objects.has(n) ? `/object/sign/selfies/${n}?token=ok` : null })));
  if (req.method === 'POST' && p.startsWith('/object/selfies/')) { objects.set(p.slice('/object/selfies/'.length), body); return send(200, { Key: p }); }
  if (req.method === 'DELETE' && p === '/object/selfies') { const { prefixes } = JSON.parse(body); prefixes.forEach(n => objects.delete(n)); return send(200, []); }
  send(404, {});
}).listen(54330);

const PORT = 3999, base = `http://localhost:${PORT}`;
const srv = spawn('npx', ['next', 'start', '-p', PORT], {
  env: {
    ...process.env, DATABASE_URL, SUPABASE_URL: 'http://localhost:54330', SUPABASE_SERVICE_ROLE_KEY: KEY, CRON_SECRET: 'cron-test',
    ADMIN_PASSWORD: 'admin-test-pw', COOKIE_SECURE: '0', NODE_NO_WARNINGS: '1',
  }, stdio: 'pipe', detached: true,
});
await new Promise((ok, fail) => { srv.stdout.on('data', d => /Ready/.test(d) && ok()); srv.on('exit', fail); setTimeout(fail, 30000); });

const call = async (p, opts = {}, sid) => {
  const r = await fetch(base + p, { redirect: 'manual', ...opts, headers: { 'Content-Type': 'application/json', ...(sid && { Cookie: 'sid=' + sid }), ...opts.headers } });
  const ct = r.headers.get('content-type') || '';
  return { r, sid: /sid=([a-f0-9]+)/.exec(r.headers.get('set-cookie') || '')?.[1], body: ct.includes('json') ? await r.json() : await r.text() };
};
const login = async (id, pw) => (await call('/api/login', { method: 'POST', body: JSON.stringify({ emp_no: id, password: pw }) })).sid;
const jpeg = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64');
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile Safari/604.1';
const punch = (sid, extra = {}, ua = IPHONE_UA) => call('/api/punch', {
  method: 'POST', headers: { 'User-Agent': ua }, body: JSON.stringify({ lat: 3.1, lng: 101.6, acc: 12, photo: jpeg, device: 'phone-0001', gpsAge: 3000, ...extra }),
}, sid);
const wait = () => pg`UPDATE hr.punches SET ts = ts - 61000`; // step past the 60 s double-tap guard without sleeping

try {
  assert.strictEqual(await login('admin', 'wrong'), undefined);
  const admin = await login('admin', 'admin-test-pw'); assert.ok(admin, 'admin login');
  assert.strictEqual((await call('/', {}, admin)).r.headers.get('location'), '/admin');

  const imp = await call('/api/admin/import', { method: 'POST', body: 'Emp No,Name,Department\nD1,Ali,Sales\nD2,"Tan, Mei",Service\n,NoId,\nadmin,Hack,', headers: { 'Content-Type': 'text/csv' } }, admin);
  assert.deepStrictEqual([imp.body.created, imp.body.updated, imp.body.errors.length], [2, 0, 2]);
  const pw = Object.fromEntries(imp.body.credentials.map(c => [c.emp_no, c.password]));
  assert.ok(pw.D1 && pw.D2 && pw.D1 !== pw.D2 && pw.D1.length >= 8, 'random initial passwords returned');
  assert.strictEqual(await login('D1', 'D1'), undefined, 'employee number is not the password');

  let emp = await login('D1', pw.D1); assert.ok(emp, 'employee login with generated password');
  let emp2 = await login('D2', pw.D2); assert.ok(emp2);
  // lockout is per IP + ID: hammering D2 must not lock D1 out on the same (office) IP
  for (let i = 0; i < 10; i++) await login('d2', 'wrong');
  assert.strictEqual((await call('/api/login', { method: 'POST', body: JSON.stringify({ emp_no: 'D2', password: pw.D2 }) })).r.status, 429);
  assert.ok(await login('D1', pw.D1), 'other staff on the same IP can still sign in');
  assert.strictEqual((await call('/api/admin/stats', {}, emp)).r.status, 403);
  assert.strictEqual((await call('/admin', {}, emp)).r.status, 307);
  assert.strictEqual((await call('/app', {}, emp)).r.status, 200);
  assert.strictEqual((await call('/app')).r.status, 307);
  assert.strictEqual((await punch(admin)).r.status, 403);
  // privacy notice must be accepted before any selfie or location is stored
  assert.strictEqual((await punch(emp)).r.status, 403, 'no punch before the privacy notice');
  assert.strictEqual(objects.size, 0);
  assert.strictEqual((await call('/api/me', {}, emp)).body.noticeAcked, false);
  assert.strictEqual((await call('/api/me', { method: 'POST', body: '{"notice":"old"}' }, emp)).r.status, 409);
  for (const s of [emp, emp2]) assert.strictEqual((await call('/api/me', { method: 'POST', body: JSON.stringify({ notice: NOTICE_VERSION }) }, s)).r.status, 200);
  assert.strictEqual((await call('/api/me', {}, emp)).body.noticeAcked, true);
  // a password from HR must be replaced before any check-in or leave
  assert.strictEqual((await punch(emp)).r.status, 403, 'no punch until they set their own password');
  assert.match((await call('/app', {}, emp)).body, /Set your own password/);
  const myPw = (sid, current, next) => call('/api/account', { method: 'POST', body: JSON.stringify({ current, next }) }, sid);
  assert.strictEqual((await myPw(emp, pw.D1, 'short')).r.status, 400);
  assert.strictEqual((await myPw(emp, pw.D1, 'd1')).r.status, 400);
  assert.strictEqual((await myPw(emp, 'wrong-current', 'my-own-pw-1')).r.status, 403);
  assert.strictEqual((await myPw(admin, 'x', 'my-own-pw-1')).r.status, 403, 'employees only');
  const otherDevice = await login('D1', pw.D1);
  const ch = await myPw(emp, pw.D1, 'my-own-pw-1');
  assert.ok(ch.r.status === 200 && ch.sid, 'fresh session for this device');
  assert.strictEqual((await call('/api/me', {}, otherDevice)).r.status, 401, 'other devices signed out');
  emp = ch.sid;
  assert.strictEqual(await login('D1', pw.D1), undefined, 'HR password no longer works');
  pw.D1 = 'my-own-pw-1';
  assert.doesNotMatch((await call('/app', {}, emp)).body, /Set your own password/);
  emp2 = (await myPw(emp2, pw.D2, 'd2-own-password')).sid; pw.D2 = 'd2-own-password';
  const privacy = (await call('/privacy')).body;
  assert.ok(privacy.includes('Selfies: <!-- -->90 days') || privacy.includes('Selfies: 90 days'), 'notice shows the live retention period');
  assert.ok(privacy.includes('lang="ms"'), 'notice is also in Bahasa Malaysia');
  assert.strictEqual((await punch(emp, { photo: undefined })).r.status, 400);
  assert.strictEqual((await punch(emp, { lat: undefined })).r.status, 400);
  const p1 = await punch(emp);
  const dbl = await punch(emp);
  assert.strictEqual(dbl.r.status, 409, 'double tap is refused');
  assert.match(dbl.body.error, /already checked in \d+ seconds ago/);
  await wait();
  const p2 = await punch(emp);
  assert.deepStrictEqual([p1.body.type, p2.body.type], ['in', 'out']);
  assert.match(p2.body.checkinId, /^CHK-\d{6}$/);
  assert.deepStrictEqual((await call('/api/me', {}, emp)).body.today.map(p => checkinId(p.id)), [p1.body.checkinId, p2.body.checkinId]);

  // search: check-in ID, employee, date, month, IP; admin only
  const find = async q => (await call('/api/admin/search?q=' + encodeURIComponent(q), {}, admin)).body;
  assert.strictEqual((await call('/api/admin/search?q=Ali', {}, emp)).r.status, 403);
  const byId = await find(p2.body.checkinId.replace('CHK-0', 'chk'));
  assert.ok(byId.length === 1 && byId[0].title.startsWith(p2.body.checkinId) && byId[0].href.endsWith('#p' + p2.body.id), 'finds the check-in by its ID');
  assert.deepStrictEqual((await find('ali')).map(h => h.kind), ['employee']);
  assert.deepStrictEqual((await find('servi')).map(h => h.title), ['Tan, Mei'], 'searches departments');
  assert.strictEqual((await find(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }))).filter(h => h.kind === 'checkin').length, 2);
  assert.strictEqual((await find('2026-11'))[0].href, '/admin/transactions?month=2026-11');
  assert.deepStrictEqual(await find('%'), [], 'LIKE wildcards are literal');

  // working hours + monthly transactions sheet
  const setRules = r => call('/api/admin/settings', { method: 'POST', body: JSON.stringify({ workRules: r }) }, admin);
  assert.strictEqual((await setRules({ start: 'nine' })).r.status, 400);
  assert.strictEqual((await setRules({ start: '00:00', end: '23:59', breakMin: 0, workDays: [0, 1, 2, 3, 4, 5, 6], holidays: [] })).r.status, 200);
  assert.strictEqual((await call('/api/admin/settings', {}, admin)).body.workRules.start, '00:00');
  const tx = (await call('/api/admin/transactions', {}, admin)).body;
  assert.deepStrictEqual(tx.groups.map(g => g.employee.emp_no).sort(), ['D1', 'D2']);
  const d1 = tx.groups.find(g => g.employee.emp_no === 'D1');
  assert.deepStrictEqual([d1.rows[0].status, d1.rows[0].actualMin, d1.rows.length], ['Present', 1, 1], 'today only: present, not absent before joining');
  assert.ok(d1.rows[0].lateHours > 0, 'late against a 00:00 start');
  assert.deepStrictEqual(tx.departments, ['Sales', 'Service']);
  assert.strictEqual((await call('/api/admin/transactions?month=2026-13', {}, admin)).r.status, 400);
  assert.strictEqual((await call('/api/admin/transactions?dept=Service', {}, admin)).body.groups.length, 1);
  const txCsv = parseCSV((await call('/api/admin/export?kind=tx', {}, admin)).body);
  assert.deepStrictEqual(txCsv[0].slice(0, 5), ['Date', 'ID', 'Name', 'Department', 'Status']);
  assert.ok(txCsv.some(r => r[0] === 'Grand Total' && r[1] === 'D1'));
  assert.strictEqual((await call('/admin/transactions', {}, admin)).r.status, 200);
  assert.strictEqual((await call('/admin/transactions', {}, emp)).r.status, 307);

  // leave: apply, rules, HR decision, report
  const kl = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
  // balances cover this year only, so in late December some of these days count towards next year
  const thisYear = (n, days) => kl(n).slice(0, 4) === kl(0).slice(0, 4) ? days : 0;
  const al = thisYear(2, 3), pend = al + thisYear(6, 0.5);
  const apply = (sid, b) => call('/api/leave', { method: 'POST', body: JSON.stringify({ type: 'AL', from: kl(2), to: kl(4), ...b }) }, sid);
  assert.strictEqual((await apply(admin)).r.status, 403, 'admins have no leave');
  assert.strictEqual((await apply(emp, { type: 'XX' })).r.status, 400);
  assert.strictEqual((await apply(emp, { from: kl(4), to: kl(2) })).r.status, 400);
  assert.strictEqual((await apply(emp, { from: kl(-40), to: kl(-40) })).r.status, 400, 'no more than 30 days back');
  assert.strictEqual((await apply(emp, { days: 99, to: kl(30) })).r.status, 400, 'over the 12-day AL entitlement');
  assert.strictEqual((await apply(emp, { attachment: 'data:image/png;base64,AAAA' })).r.status, 400);
  const a1 = await apply(emp, { reason: 'Family trip', attachment: jpeg });
  assert.strictEqual(a1.r.status, 200);
  assert.strictEqual((await apply(emp, { from: kl(3), to: kl(3) })).r.status, 409, 'overlaps');
  assert.strictEqual((await apply(emp, { type: 'MC', from: kl(6), to: kl(6), half: 'am' })).r.status, 200);
  assert.strictEqual((await apply(emp, { type: 'AL', from: kl(6), to: kl(6), half: 'pm' })).r.status, 200, 'morning and afternoon halves can both be taken');
  assert.strictEqual((await apply(emp, { type: 'AL', from: kl(6), to: kl(7), half: 'pm' })).r.status, 400, 'half day is one day');
  const myLv = (await call('/api/leave', {}, emp)).body;
  assert.deepStrictEqual(myLv.balances.find(b => b.code === 'AL'), { code: 'AL', name: 'Annual leave', days: 12, default: 12, custom: false, doc: false, used: 0, pending: pend, left: 12 - pend });
  const nextYear = myLv.years[+kl(0).slice(0, 4) + 1].find(b => b.code === 'AL');
  assert.strictEqual(nextYear.left, 12 - (3.5 - pend), 'next year has its own entitlement');
  assert.deepStrictEqual([myLv.leaves.length, myLv.leaves.at(-1).attachment], [3, true]);
  assert.strictEqual((await call('/api/leave', {}, emp2)).body.leaves.length, 0, 'staff only see their own leave');
  assert.strictEqual((await call('/api/leave', { method: 'POST', body: JSON.stringify({ cancel: a1.body.id }) }, emp2)).r.status, 409, 'cannot cancel someone else\'s');

  const queue = (await call('/api/admin/leave', {}, admin)).body;
  assert.deepStrictEqual(queue.map(l => l.type), ['AL', 'MC', 'AL']);
  assert.ok(queue[0].attachment_url, 'HR gets a link to the document');
  assert.strictEqual(queue[0].balance.left, kl(6).slice(0, 4) === kl(2).slice(0, 4) ? 8.5 : 9, 'balance for the year the leave starts in');
  assert.strictEqual((await call('/api/admin/leave', {}, emp)).r.status, 403);
  const alerts = (await call('/api/admin/alerts', {}, admin)).body;
  assert.deepStrictEqual(alerts.find(x => x.key === 'leave'), { key: 'leave', level: 'action', title: '3 leave applications to approve',
    detail: 'Tan, Mei, Tan, Mei, Tan, Mei · 3 start within a week'.replaceAll('Tan, Mei', queue[0].name), href: '/admin?tab=leave' });
  assert.strictEqual((await call('/api/admin/alerts', {}, emp)).r.status, 403);
  const decide = (id, decision, note) => call('/api/admin/leave', { method: 'POST', body: JSON.stringify({ id, decision, note }) }, admin);
  assert.strictEqual((await decide(a1.body.id, 'maybe')).r.status, 400);
  assert.strictEqual((await decide(a1.body.id, 'approved')).r.status, 200);
  assert.strictEqual((await decide(a1.body.id, 'rejected')).r.status, 409, 'decided once');
  assert.strictEqual((await decide(queue[1].id, 'rejected', 'Need the MC')).r.status, 200);
  assert.strictEqual((await call('/api/leave', { method: 'POST', body: JSON.stringify({ cancel: queue[2].id }) }, emp)).r.status, 200);
  const after = (await call('/api/leave', {}, emp)).body;
  assert.deepStrictEqual(after.leaves.map(l => [l.status, l.note]), [['cancelled', null], ['rejected', 'Need the MC'], ['approved', null]]);
  assert.deepStrictEqual(after.balances.find(b => b.code === 'AL').left, 12 - al);
  const txl = (await call(`/api/admin/transactions?from=${kl(1)}&to=${kl(5)}&emp=${queue[0].user_id}`, {}, admin)).body.groups[0];
  assert.deepStrictEqual(txl.rows.map(r => r.remark), ['AL', 'AL', 'AL'], 'approved future leave appears; other days are not yet absent');
  assert.strictEqual(txl.total.leave, 3);
  assert.strictEqual((await find(leaveId(a1.body.id)))[0].kind, 'leave');
  assert.strictEqual((await call('/app?tab=leave', {}, emp)).r.status, 200);
  assert.strictEqual((await call('/api/admin/settings', { method: 'POST', body: JSON.stringify({ leaveTypes: [] }) }, admin)).r.status, 400);

  const st = (await call('/api/admin/stats', {}, admin)).body;
  assert.deepStrictEqual([st.total, st.present, st.onDuty, st.recent.length], [2, 1, 0, 2]);
  const ph = await call('/photos/' + st.recent[0].photo, {}, admin);
  assert.strictEqual(ph.r.status, 302);
  assert.strictEqual((await fetch(ph.r.headers.get('location'))).status, 200, 'signed URL serves the photo');
  assert.strictEqual((await fetch(st.recent[1].photo_url)).status, 200, 'dashboard gets batch-signed URLs');
  assert.strictEqual((await call('/photos/' + st.recent[0].photo, {}, emp)).r.status, 403);
  assert.strictEqual((await call('/photos/..%2f..%2fbucket.jpg', {}, admin)).r.status, 404);
  assert.strictEqual(objects.size, 3, '2 selfies + 1 leave document');

  assert.match((await call('/api/admin/export?kind=punches', {}, admin)).body, /D1,Ali,Sales,.*Check in,3\.1,101\.6,12,/);
  assert.match((await call('/api/admin/export?kind=hours', {}, admin)).body, /D1,Ali,Sales,[\d-]+,[\d:]+,[\d:]+,0\.02,2,Complete,1/);

  const emps = (await call('/api/admin/employees', {}, admin)).body, id = emps.find(e => e.emp_no === 'D1').id;

  // work sites, per-employee report, audit columns
  const sites = body => call('/api/admin/settings', { method: 'POST', body: JSON.stringify(body) }, admin);
  assert.strictEqual((await sites({ sites: [{ name: 'HQ', lat: 3.1, lng: 101.6, radius: 5 }] })).r.status, 400);
  assert.strictEqual((await sites({ sites: [{ name: 'HQ', lat: 3.1, lng: 101.6, radius: 150 }] })).r.status, 200);
  assert.deepStrictEqual((await call('/api/admin/settings', {}, admin)).body.sites, [{ name: 'HQ', lat: 3.1, lng: 101.6, radius: 150 }]);
  const rep = (await call(`/api/admin/employees/${id}/report`, {}, admin)).body;
  assert.deepStrictEqual([rep.employee.emp_no, rep.employee.notice_version], ['D1', NOTICE_VERSION]);
  assert.deepStrictEqual(rep.sites, [{ name: 'HQ', lat: 3.1, lng: 101.6, radius: 150 }], 'report carries the geofences for its maps');
  assert.deepStrictEqual([rep.summary.daysPresent, rep.summary.flagged, rep.summary.missingCheckouts, rep.days.length, rep.punches.length], [1, 1, 0, 1, 2]);
  const [pOut, pIn] = rep.punches; // newest first
  assert.deepStrictEqual([pOut.type, pOut.site.inside, pOut.flags.map(f => f.code)], ['out', true, ['short']]);
  assert.deepStrictEqual([pIn.device, pIn.gps_age, pIn.flags], ['phone-0001', 3, []]);
  assert.ok(pIn.photo_url && pIn.ua.includes('iPhone'));
  assert.strictEqual((await call(`/api/admin/employees/${id}/report`, {}, emp)).r.status, 403);
  assert.strictEqual((await call('/api/admin/employees/999999/report', {}, admin)).r.status, 404);
  const mine = (await call(`/api/admin/export?kind=punches&emp=${id}`, {}, admin)).body;
  assert.match(mine, /D1,Ali,.*,HQ,0 m,/);
  assert.match(mine, /Checked out \d+ min after checking in/);
  assert.doesNotMatch((await call(`/api/admin/export?kind=punches&emp=${emps.find(e => e.emp_no === 'D2').id}`, {}, admin)).body, /D1,Ali/);
  assert.match((await call(`/api/admin/export?kind=hours&emp=${id}`, {}, admin)).body, /,1\r?\n?$/, 'hours CSV counts flagged punches');
  assert.strictEqual((await pg`SELECT value FROM hr.settings WHERE key = 'schema_version'`)[0].value, '8');

  assert.strictEqual((await call(`/api/admin/employees/${id}`, { method: 'POST', body: '{"password":"123"}' }, admin)).r.status, 400);
  await call(`/api/admin/employees/${id}`, { method: 'POST', body: '{"active":false}' }, admin);
  assert.strictEqual((await call('/api/me', {}, emp)).r.status, 401, 'deactivated employee is signed out');

  // photo retention + cleanup
  assert.strictEqual((await call('/api/admin/settings', {}, admin)).body.retentionDays, 90);
  // space used comes from Supabase's storage.objects (stand-in table here)
  await pg`CREATE SCHEMA IF NOT EXISTS storage`;
  await pg`CREATE TABLE IF NOT EXISTS storage.objects(bucket_id text, metadata jsonb)`;
  await pg`DELETE FROM storage.objects`;
  await pg`INSERT INTO storage.objects VALUES ('selfies', '{"size": 41000}'), ('selfies', '{"size": 9000}'), ('other', '{"size": 7}')`;
  assert.strictEqual((await call('/api/admin/settings', {}, admin)).body.bytes, 50000);
  await pg`DELETE FROM storage.objects`;
  assert.strictEqual((await call('/api/admin/settings', { method: 'POST', body: '{"retentionDays":-1}' }, admin)).r.status, 400);
  assert.strictEqual((await call('/api/admin/settings', { method: 'POST', body: '{"retentionDays":30}' }, emp)).r.status, 401); // emp signed out above
  await call('/api/admin/settings', { method: 'POST', body: '{"retentionDays":30}' }, admin);
  await pg`UPDATE hr.punches SET ts = ts - ${31 * 864e5} WHERE type = 'in'`; // age the check-in photo past 30 days
  assert.strictEqual((await call('/api/cron/cleanup')).r.status, 401);
  assert.strictEqual((await call('/api/cron/cleanup', { headers: { Authorization: 'Bearer wrong!!!' } })).r.status, 401);
  const cron = await call('/api/cron/cleanup', { headers: { Authorization: 'Bearer cron-test' } });
  assert.deepStrictEqual(cron.body, { retentionDays: 30, attendanceDays: 0, photosDeleted: 1, punchesDeleted: 0 });
  assert.strictEqual(objects.size, 2, 'old photo removed from storage; the leave document is kept');
  const [{ n }] = await pg`SELECT COUNT(*)::int n FROM hr.punches`;
  assert.strictEqual(n, 2, 'attendance rows are kept');
  assert.match((await call('/api/admin/export?kind=punches&from=2000-01-01&to=2100-01-01', {}, admin)).body, /\(photo expired\)/);
  assert.deepStrictEqual((await call('/api/admin/settings', { method: 'POST', body: '{"cleanNow":true}' }, admin)).body, { retentionDays: 30, attendanceDays: 0, photosDeleted: 0, punchesDeleted: 0 });
  // attendance retention: HR-set, at least a year, deletes rows past it and shows on the privacy notice
  assert.strictEqual((await call('/api/admin/settings', { method: 'POST', body: '{"attendanceDays":30}' }, admin)).r.status, 400);
  assert.strictEqual((await call('/api/admin/settings', { method: 'POST', body: '{"attendanceDays":400}' }, admin)).r.status, 200);
  assert.ok((await call('/privacy')).body.includes('400 days'), 'notice shows the attendance retention period');
  await pg`UPDATE hr.punches SET ts = ts - ${400 * 864e5} WHERE type = 'in'`;
  await pg`UPDATE hr.leaves SET start_day = '2020-01-01', end_day = '2020-01-03' WHERE attachment IS NOT NULL`; // the leave with a document, long past
  assert.deepStrictEqual((await call('/api/admin/settings', { method: 'POST', body: '{"cleanNow":true}' }, admin)).body,
    { retentionDays: 30, attendanceDays: 400, photosDeleted: 0, punchesDeleted: 1 });
  assert.deepStrictEqual((await pg`SELECT type FROM hr.punches`).map(r => r.type), ['out'], 'only the record past 400 days is deleted');
  assert.deepStrictEqual([(await pg`SELECT COUNT(*)::int n FROM hr.leaves`)[0].n, objects.size], [2, 1], 'old leave and its document are deleted too');
  await call('/api/admin/settings', { method: 'POST', body: '{"attendanceDays":0}' }, admin);
  // RLS: Supabase's anon role must not see HR tables
  const [rls] = await pg`SELECT bool_and(relrowsecurity) ok FROM pg_class WHERE relnamespace = 'hr'::regnamespace AND relkind = 'r'`;
  assert.ok(rls.ok, 'RLS enabled on every hr table');

  // shift across midnight: a check-in 10 h ago dated yesterday is closed by the next tap, filed under yesterday
  const yesterday = new Date(Date.now() - 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
  const d2 = (await pg`SELECT id FROM hr.users WHERE emp_no = 'D2'`)[0].id;
  assert.strictEqual((await punch(emp2)).body.type, 'in');
  await pg`UPDATE hr.punches SET ts = ts - ${10 * 3600e3}, day = ${yesterday} WHERE user_id = ${d2}`;
  assert.deepStrictEqual((await call('/api/me', {}, emp2)).body.today.map(p => p.type), ['in'], 'employee still sees the open shift');
  assert.strictEqual((await punch(emp2)).body.type, 'out');
  await wait();
  assert.deepStrictEqual((await pg`SELECT type, day FROM hr.punches WHERE user_id = ${d2} ORDER BY ts`).map(r => [r.type, r.day]),
    [['in', yesterday], ['out', yesterday]]);
  // a check-in forgotten for over 16 h does not swallow the next morning's check-in
  assert.strictEqual((await punch(emp2)).body.type, 'in');
  await pg`UPDATE hr.punches SET ts = ts - ${17 * 3600e3} WHERE user_id = ${d2} AND type = 'in' AND day <> ${yesterday}`;
  assert.strictEqual((await punch(emp2)).body.type, 'in');
  const d2rep = (await call(`/api/admin/employees/${d2}/report?from=${yesterday}`, {}, admin)).body;
  assert.ok(d2rep.punches.every(p => p.flags.some(f => f.code === 'shared')), 'phone used by D1 and D2 is flagged');

  // manual add: generated password works once, duplicates and the admin ID are refused
  const add = body => call('/api/admin/employees', { method: 'POST', body: JSON.stringify(body) }, admin);
  const d3 = await add({ emp_no: 'D3', name: 'Siti', department: 'HR' });
  assert.strictEqual(d3.r.status, 200);
  assert.ok(await login('D3', d3.body.password), 'manually added employee can sign in with the generated password');
  assert.strictEqual((await add({ emp_no: 'D4', name: 'Raj', password: 'chosen-pw' })).body.password, null, 'chosen password is not echoed');
  assert.ok(await login('D4', 'chosen-pw'));
  assert.strictEqual((await add({ emp_no: 'D3', name: 'Dup' })).r.status, 409);
  assert.strictEqual((await add({ emp_no: 'admin', name: 'Hack' })).r.status, 409);
  assert.strictEqual((await add({ emp_no: 'D5', name: 'X', password: '123' })).r.status, 400);
  assert.strictEqual((await add({ emp_no: 'D6' })).r.status, 400);
  assert.strictEqual((await call('/api/admin/employees', { method: 'POST', body: '{"emp_no":"D7","name":"Y"}' }, emp2)).r.status, 403);

  // admin changes own password: needs the current one, signs out other sessions, rate-limited
  const chpw = (sid, body) => call('/api/admin/password', { method: 'POST', body: JSON.stringify(body) }, sid);
  assert.strictEqual((await chpw(emp2, { current: 'x', next: 'new-admin-pw-1' })).r.status, 403, 'employees cannot use it');
  assert.strictEqual((await chpw(admin, { current: 'admin-test-pw', next: 'short' })).r.status, 400);
  assert.strictEqual((await chpw(admin, { current: 'wrong', next: 'new-admin-pw-1' })).r.status, 403);
  const changed = await chpw(admin, { current: 'admin-test-pw', next: 'new-admin-pw-1' });
  assert.strictEqual(changed.r.status, 200);
  assert.ok(changed.sid && changed.sid !== admin, 'session is reissued');
  assert.strictEqual((await call('/api/admin/stats', {}, admin)).r.status, 401, 'old admin session is signed out');
  assert.strictEqual((await call('/api/admin/stats', {}, changed.sid)).r.status, 200);
  assert.strictEqual(await login('admin', 'admin-test-pw'), undefined);
  const admin2 = await login('admin', 'new-admin-pw-1'); assert.ok(admin2);
  for (let i = 0; i < 5; i++) await chpw(admin2, { current: 'wrong', next: 'another-pw-22' });
  assert.strictEqual((await chpw(admin2, { current: 'new-admin-pw-1', next: 'another-pw-22' })).r.status, 429, 'guessing is rate-limited');

  // field staff checkpoints
  const find2 = async q => (await call('/api/admin/search?q=' + encodeURIComponent(q), {}, admin2)).body;
  const fs = (await call('/api/admin/employees', {}, admin2)).body.find(e => e.emp_no === 'D2');
  assert.strictEqual(fs.field, false);
  const cpt = (checkpoint, extra) => punch(emp2, { checkpoint, ...extra });
  assert.strictEqual((await cpt({ place: 'Shop A' })).r.status, 403, 'only field staff');
  assert.strictEqual((await call(`/api/admin/employees/${fs.id}`, { method: 'POST', body: '{"field":true}' }, admin2)).r.status, 200);
  await wait();
  if ((await call('/api/me', {}, emp2)).body.today.at(-1)?.type === 'in') { await punch(emp2); await wait(); } // D2 is still on shift from earlier
  assert.strictEqual((await cpt({ place: 'Shop A' })).r.status, 409, 'check in first');
  assert.strictEqual((await punch(emp2)).body.type, 'in');
  assert.strictEqual((await cpt({ place: '  ' })).r.status, 400, 'place is required');
  const c1 = await cpt({ place: 'Senheng Bukit Tinggi', note: 'Restocked brochures' }, { lat: 3.0, lng: 101.45 });
  assert.deepStrictEqual([c1.r.status, c1.body.type, c1.body.place, c1.body.site], [200, 'checkpoint', 'Senheng Bukit Tinggi', null]);
  assert.strictEqual((await cpt({ place: 'Shop B' })).r.status, 409, 'one checkpoint a minute');
  await wait();
  assert.strictEqual((await cpt({ place: 'Shop B' })).r.status, 200);
  assert.strictEqual((await punch(emp2)).body.type, 'out', 'checkpoints do not toggle check-in/out');
  assert.deepStrictEqual((await call('/api/me', {}, emp2)).body.today.slice(-4).map(p => p.type), ['in', 'checkpoint', 'checkpoint', 'out']);
  const rep2 = (await call(`/api/admin/employees/${fs.id}/report`, {}, admin2)).body;
  const cpRow = rep2.punches.find(p => p.id === c1.body.id);
  assert.deepStrictEqual([cpRow.place, cpRow.note, cpRow.flags.some(f => f.code === 'offsite')], ['Senheng Bukit Tinggi', 'Restocked brochures', false]);
  assert.match((await find2('Senheng')).at(0).title, /Checkpoint at Senheng Bukit Tinggi/);
  const tx2 = (await call(`/api/admin/transactions?emp=${fs.id}`, {}, admin2)).body.groups[0];
  assert.match(tx2.rows[0].remark, /2 checkpoints/);
  assert.match((await call(`/api/admin/export?kind=punches&emp=${fs.id}`, {}, admin2)).body, /Checkpoint,.*Senheng Bukit Tinggi,Restocked brochures/);

  assert.strictEqual((await call('/api/admin/holidays?year=2027&state=Atlantis', {}, admin2)).r.status, 400);
  assert.strictEqual((await call('/api/admin/holidays?year=2027&state=Selangor', {}, emp2)).r.status, 403, 'HR only');
  // add / edit employee pages
  const ne = (await call('/api/admin/employees', { method: 'POST', body: JSON.stringify({ emp_no: 'E9', name: 'Edit Me', department: 'Sales', field: true }) }, admin2)).body;
  assert.ok(ne.password, 'generated password returned once');
  const one = (await call(`/api/admin/employees/${ne.id}`, {}, admin2)).body;
  assert.deepStrictEqual([one.emp_no, one.name, one.department, one.field, one.active], ['E9', 'Edit Me', 'Sales', true, true]);
  assert.strictEqual((await call(`/api/admin/employees/${ne.id}`, {}, emp2)).r.status, 403, 'HR only');
  const ed = body => call(`/api/admin/employees/${ne.id}`, { method: 'POST', body: JSON.stringify(body) }, admin2);
  assert.strictEqual((await ed({ emp_no: 'D2' })).r.status, 409, 'ID already taken');
  assert.strictEqual((await ed({ name: '  ' })).r.status, 400);
  assert.strictEqual((await ed({ emp_no: 'E10', name: 'Edited', department: '' })).r.status, 200);
  const two = (await call(`/api/admin/employees/${ne.id}`, {}, admin2)).body;
  assert.deepStrictEqual([two.emp_no, two.name, two.department, two.field], ['E10', 'Edited', '', true], 'untouched fields kept');
  const gen = (await ed({ password: true })).body.password;
  assert.match(gen, /^[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}$/, 'readable: no 0/o/1/l/i');
  assert.strictEqual((await call('/api/login', { method: 'POST', body: JSON.stringify({ emp_no: 'E10', password: gen }) })).r.status, 200, 'signs in with new ID and password');

  // delete employee: only when inactive, ID typed to confirm; takes their check-ins and photos with them
  await pg`INSERT INTO hr.punches (user_id, type, ts, day, lat, lng, photo) VALUES (${ne.id}, 'in', 1, '2026-01-01', 3.1, 101.6, 'del_me.jpg')`;
  objects.set('del_me.jpg', Buffer.from('x'));
  const delE = confirm => call(`/api/admin/employees/${ne.id}`, { method: 'DELETE', body: JSON.stringify({ confirm }) }, admin2);
  assert.strictEqual((await delE('E10')).r.status, 409, 'active employees cannot be deleted');
  await ed({ active: false });
  assert.strictEqual((await delE('E1')).r.status, 400, 'wrong ID typed');
  assert.strictEqual((await call(`/api/admin/employees/${ne.id}`, { method: 'DELETE', body: '{"confirm":"E10"}' }, emp2)).r.status, 403, 'HR only');
  const gone = await delE('E10');
  assert.deepStrictEqual([gone.r.status, gone.body.punches, gone.body.files], [200, 1, 1]);
  assert.strictEqual(objects.has('del_me.jpg'), false, 'selfie deleted from storage');
  assert.strictEqual((await pg`SELECT COUNT(*)::int n FROM hr.punches WHERE user_id = ${ne.id}`)[0].n, 0);
  assert.strictEqual((await call(`/api/admin/employees/${ne.id}`, {}, admin2)).r.status, 404);

  // per-employee leave entitlement, and HR logging leave
  const q0 = (await call(`/api/admin/employees/${fs.id}`, {}, admin2)).body.leave.find(b => b.code === 'AL');
  assert.deepStrictEqual([q0.days, q0.default, q0.custom], [12, 12, false]);
  const setQ = leaveQuota => call(`/api/admin/employees/${fs.id}`, { method: 'POST', body: JSON.stringify({ leaveQuota }) }, admin2);
  for (const bad of [{ AL: 2.3 }, { AL: 'x' }, { ZZ: 1 }, { AL: -1 }, [1]]) assert.strictEqual((await setQ(bad)).r.status, 400, JSON.stringify(bad));
  assert.strictEqual((await setQ({ AL: 3, MC: '', EL: 3 })).r.status, 200);
  const q1 = (await call(`/api/admin/employees/${fs.id}`, {}, admin2)).body.leave;
  assert.deepStrictEqual(q1.filter(b => b.custom).map(b => [b.code, b.days, b.default]), [['AL', 3, 12]], 'same-as-default and blank are not overrides');
  assert.strictEqual((await call('/api/leave', {}, emp2)).body.balances.find(b => b.code === 'AL').days, 3, 'employee sees their own entitlement');
  const mon = (() => { const d = new Date(Date.now() + (new Date().getMonth() < 3 ? 30 : -60) * 864e5); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d; })();
  const dayN = n => new Date(mon.getTime() + n * 864e5).toISOString().slice(0, 10);
  const logLv = (extra, force) => call('/api/admin/leave', { method: 'POST', body: JSON.stringify({ log: { user_id: fs.id, type: 'AL', from: dayN(0), to: dayN(4), reason: 'paper form', ...extra }, force }) }, admin2);
  const used = (await call(`/api/admin/employees/${fs.id}`, {}, admin2)).body.leave.find(b => b.code === 'AL');
  const over = await logLv();
  if (used.left < 5) assert.strictEqual(over.r.status, 422, 'over the entitlement: HR is asked first');
  const lg = over.r.status === 200 ? over : await logLv({}, true);
  assert.strictEqual(lg.r.status, 200);
  const [row] = await pg`SELECT status, decided_by, note FROM hr.leaves WHERE id = ${lg.body.id}`;
  assert.deepStrictEqual([row.status, row.note, !!row.decided_by], ['approved', 'Logged by HR', true]);
  assert.strictEqual((await logLv({}, true)).r.status, 409, 'no double logging');
  assert.strictEqual((await logLv({ user_id: 999999 })).r.status, 400);
  assert.strictEqual((await call('/api/admin/leave', { method: 'POST', body: JSON.stringify({ log: { user_id: fs.id, type: 'AL', from: dayN(0), to: dayN(0) } }) }, emp2)).r.status, 403, 'HR only');
  assert.ok((await call(`/api/admin/employees/${fs.id}`, {}, admin2)).body.leave.find(b => b.code === 'AL').left < used.left);

  console.log('All checks passed');
} catch (e) { console.error(e); process.exitCode = 1; }
finally { process.kill(-srv.pid); storage.close(); await pg.end(); }
