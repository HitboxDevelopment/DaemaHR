// Made-up sample data for the local demo (scripts/demo.mjs). Every person, shop and number here is fictional.
import crypto from 'node:crypto';
import { NOTICE_VERSION } from '../lib/hr.ts';

const TZ = 'Asia/Kuala_Lumpur';
const hash = pw => { const salt = crypto.randomBytes(16).toString('hex'); return salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex'); }; // same as lib/db.ts
const dayOf = ts => new Date(ts).toLocaleDateString('en-CA', { timeZone: TZ });
const at = (day, min) => Date.parse(`${day}T00:00:00+08:00`) + min * 60e3; // minutes after midnight, Malaysia time
const addDays = (day, n) => new Date(Date.parse(day + 'T00:00Z') + n * 864e5).toISOString().slice(0, 10);
const dow = day => new Date(day + 'T00:00Z').getUTCDay();

// deterministic randomness, so every reset looks the same
let seedN = 20261209;
const rnd = () => { seedN = (seedN + 0x6d2b79f5) | 0; let t = seedN; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = a => a[Math.floor(rnd() * a.length)];

const HQ = { name: 'Head Office', lat: 3.040334, lng: 101.59725, radius: 150 };
const WH = { name: 'Klang Warehouse', lat: 3.0319, lng: 101.445, radius: 200 };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const LAPTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// [emp_no, name, department, style]
const STAFF = [
  ['000101', 'Nurul Aina binti Rahman', 'Admin', {}],
  ['000102', 'Lim Wei Jie', 'Sales', { field: true }],
  ['000103', 'Muhammad Hafiz bin Kamal', 'Service', {}],
  ['000104', 'Priya a/p Subramaniam', 'Sales', {}],
  ['000105', 'Tan Mei Ling', 'Warehouse', { site: WH }],
  ['000106', 'Ahmad Faizal bin Yusof', 'Service', {}],
  ['000107', 'Siti Khadijah binti Omar', 'Admin', { early: true }],
  ['000108', 'Wong Kar Hoe', 'Warehouse', { site: WH, late: true }],
  ['000109', 'Rajesh a/l Kumar', 'Technical', { ot: true }],
  ['000110', 'Farah Nadia binti Ismail', 'Sales', { field: true }],
  ['000111', 'Chong Ying Xuan', 'Technical', {}],
  ['000112', 'Mohd Amirul bin Zainal', 'Warehouse', { site: WH, newJoiner: true }],
  ['000113', 'Kavitha a/p Raman', 'Admin', { joinedToday: true }], // hasn't signed in yet: must set a password, then accept the notice
];
const SHOPS = ['Senheng Bukit Tinggi', 'Harvey Norman IOI Mall', 'SenQ Sunway Pyramid', 'Courts Klang', 'Kedai Elektrik Ah Seng',
  'Best Denki Mid Valley', 'Mydin Subang', 'AEON Shah Alam', 'Elektrik Jaya Kapar', 'Tesco Extra Klang'];
const NOTES = ['Checked stock and display', 'Delivered new brochures', 'Met the store manager about Q1 promo', 'Collected cheque',
  'Training for new promoters', 'Followed up on warranty claim', ''];

/** Fill an empty demo database: staff, sites, rules, two months of attendance, checkpoints and leave. */
export async function seed(sql, staffPw) {
  const today = dayOf(Date.now()), nowMin = Math.floor((Date.now() - at(today, 0)) / 60e3);
  const start = (() => { const [y, m] = today.split('-').map(Number); return `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, '0')}-01`; })();
  const holidays = [
    { date: '2026-12-11', name: "Sultan of Selangor's Birthday" }, { date: '2026-12-25', name: 'Christmas Day' },
    { date: '2027-01-01', name: "New Year's Day" }, { date: '2027-02-06', name: 'Chinese New Year' }, { date: '2027-02-07', name: 'Chinese New Year (2nd day)' },
  ];
  const isHoliday = d => holidays.some(h => h.date === d);
  const workDay = d => dow(d) >= 1 && dow(d) <= 5 && !isHoliday(d);
  const workDays = (from, n) => { const out = []; for (let d = from; out.length < n; d = addDays(d, 1)) if (workDay(d)) out.push(d); return out; };
  const pastWorkDays = n => { const out = []; for (let d = addDays(today, -1); out.length < n; d = addDays(d, -1)) if (workDay(d)) out.push(d); return out; };

  await sql`INSERT INTO hr.settings VALUES ('sites', ${JSON.stringify([HQ, WH])}), ('work_rules', ${JSON.stringify({
    start: '08:00', end: '17:30', breakMin: 60, otAfter: 30, workDays: [1, 2, 3, 4, 5], holidays })})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;

  const users = [];
  for (const [emp_no, name, department, style] of STAFF) {
    const created = style.joinedToday ? Date.now() - 3600e3 : style.newJoiner ? at(pastWorkDays(8).at(-1), 9 * 60) : at(start, 0);
    const [{ id }] = await sql`INSERT INTO hr.users (emp_no, name, department, pass, field, created, must_change_pw, notice_version, notice_at)
      VALUES (${emp_no}, ${name}, ${department}, ${hash(staffPw)}, ${!!style.field}, ${created}, ${!!style.joinedToday},
              ${style.joinedToday ? null : NOTICE_VERSION}, ${style.joinedToday ? null : created + 3600e3}) RETURNING id`;
    users.push({ id, emp_no, name, department, ...style, created, ua: rnd() < 0.5 ? IPHONE : ANDROID, device: crypto.randomUUID(),
      ip: `175.143.${between(1, 254)}.${between(1, 254)}` });
  }
  const U = no => users.find(u => u.emp_no === no);
  const [admin] = await sql`SELECT id FROM hr.users WHERE role = 'admin'`;

  // leave: decided first, so attendance can leave those days empty
  const leaveRows = [], off = new Map(); // "uid|day" → 'full' | 'pm'
  const addLeave = (u, type, days, status, extra = {}) => {
    const half = extra.half ?? null;
    leaveRows.push({ user_id: u.id, type, start_day: days[0], end_day: days.at(-1), half, days: half ? 0.5 : days.length,
      reason: extra.reason ?? '', attachment: extra.doc ? `leave/${u.id}_${at(days[0], 7 * 60)}.jpg` : null, status,
      created: at(addDays(days[0], extra.appliedBefore ?? -3), 10 * 60), decided_by: status === 'pending' ? null : admin.id,
      decided_at: status === 'pending' ? null : at(addDays(days[0], (extra.appliedBefore ?? -3) + 1), 9 * 60), note: extra.note ?? null });
    if (status === 'approved' || extra.stayHome) for (const d of days) off.set(`${u.id}|${d}`, half ?? 'full');
  };
  const past = pastWorkDays(30);
  addLeave(U('000104'), 'AL', [past[22], past[21], past[20]].sort(), 'approved', { reason: 'Family trip to Penang' });
  addLeave(U('000105'), 'MC', [past[8]], 'approved', { doc: true, reason: 'Fever', appliedBefore: 0 });
  addLeave(U('000110'), 'AL', [past[4]], 'approved', { half: 'pm', reason: 'Bank appointment' });
  addLeave(U('000108'), 'EL', [past[12]], 'rejected', { reason: 'Personal matter', note: 'Please apply at least a day ahead for planned leave', appliedBefore: 0 });
  addLeave(U('000106'), 'MC', [past[0]], 'pending', { doc: true, reason: 'Food poisoning', appliedBefore: 0, stayHome: true });
  addLeave(U('000101'), 'AL', workDays(addDays(today, 5), 3), 'pending', { reason: "Sister's wedding in Ipoh", appliedBefore: -10 });
  addLeave(U('000109'), 'AL', workDays(addDays(today, 12), 2), 'approved', { reason: 'School holidays', appliedBefore: -9 });
  if (leaveRows.length) await sql`INSERT INTO hr.leaves ${sql(leaveRows)}`;

  // attendance
  const punches = [], objects = [];
  const near = (site, m = 60) => ({ lat: site.lat + (rnd() - 0.5) * m / 55500, lng: site.lng + (rnd() - 0.5) * m / 55500 });
  const add = (u, day, type, min, extra = {}) => {
    if (min > nowMin && day === today) return;
    const ts = at(day, min) + between(0, 59) * 1000, photo = `${day}_${u.id}_${ts}.jpg`;
    const loc = extra.loc ?? near(extra.site ?? u.site ?? HQ);
    punches.push({ user_id: u.id, type, ts, day, lat: loc.lat, lng: loc.lng, acc: extra.acc ?? between(5, 22), photo, ua: extra.ua ?? u.ua,
      ip: u.ip, device: extra.device ?? u.device, gps_age: between(1, 12), place: extra.place ?? null, note: extra.note ?? null });
    objects.push({ bucket_id: 'selfies', name: photo, metadata: JSON.stringify({ size: between(38000, 61000) }) });
  };
  const sharedDay = past[6], laptopDay = past[3], missedOut = past[1], saturday = (() => { let d = addDays(today, -1); while (dow(d) !== 6) d = addDays(d, -1); return d; })();
  for (let d = start; d <= today; d = addDays(d, 1)) {
    for (const u of users) {
      if (d < dayOf(u.created) || u.joinedToday) continue;
      if (u.ot && d === saturday) { add(u, d, 'in', 9 * 60 + 2); add(u, d, 'out', 13 * 60 + 15); continue; } // Saturday OT
      if (!workDay(d) || off.get(`${u.id}|${d}`) === 'full') continue;
      if (d < today && rnd() < 0.025) continue; // the odd unexplained absence
      const inMin = u.late && rnd() < 0.45 ? between(8 * 60 + 3, 8 * 60 + 25) : u.early ? between(7 * 60 + 15, 7 * 60 + 35) : between(7 * 60 + 35, 8 * 60 + (rnd() < 0.12 ? 15 : 0));
      let outMin = off.get(`${u.id}|${d}`) === 'pm' ? between(12 * 60 + 55, 13 * 60 + 10)
        : u.ot && rnd() < 0.5 ? between(18 * 60 + 15, 20 * 60) : between(17 * 60 + 30, 17 * 60 + 55);
      const extra = u.emp_no === '000111' && d === laptopDay ? { ua: LAPTOP, acc: 1800, loc: { lat: 3.0733, lng: 101.5185 } } // a laptop check-in from home
        : u.emp_no === '000103' && d === sharedDay ? { device: U('000106').device } : {}; // borrowed a colleague's phone
      if (u.field) {
        add(u, d, 'in', inMin, { ...extra, loc: near(HQ, 120) });
        const stops = between(2, 4);
        let t = inMin + between(50, 80);
        for (let i = 0; i < stops && t < outMin - 40; i++, t += between(70, 120)) {
          const shop = pick(SHOPS);
          add(u, d, 'checkpoint', t, { loc: { lat: 3.0 + rnd() * 0.12, lng: 101.42 + rnd() * 0.2 }, place: shop, note: pick(NOTES) || null });
        }
        outMin = Math.max(outMin, t);
        if (d !== today) add(u, d, 'out', outMin, { loc: near(HQ, 300) });
        continue;
      }
      add(u, d, 'in', inMin, extra);
      if (d === today || (u.emp_no === '000103' && d === missedOut)) continue; // still on shift today; forgot to check out
      add(u, d, 'out', outMin, extra);
    }
  }
  punches.sort((a, b) => a.ts - b.ts);
  for (let i = 0; i < punches.length; i += 500) await sql`INSERT INTO hr.punches ${sql(punches.slice(i, i + 500))}`;
  for (let i = 0; i < objects.length; i += 500) await sql`INSERT INTO storage.objects ${sql(objects.slice(i, i + 500))} ON CONFLICT (name) DO NOTHING`;
  console.log(`Sample data: ${users.length} staff, ${punches.length} check-ins/checkpoints, ${leaveRows.length} leave applications.`);
}
