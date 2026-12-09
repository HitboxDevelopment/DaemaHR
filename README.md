# DAEMA HR

Attendance and HR portal for DAEMA staff, meant to be served at **https://daema.hr.hitbox.my**.

- **Employees** (phone-first): sign in, then check in or check out with a front-camera selfie and GPS location, and see today's log. A full-screen confirmation shows after each tap, and the server refuses a second tap within 60 seconds, so a double tap can't check someone in and straight back out.
- **Shifts across midnight**: a check-in less than 16 hours old is still open, so a 22:00–06:00 shift is one shift filed under the day it started. After 16 hours, an open check-in counts as forgotten and the next tap starts a new day.
- **Admins**: dashboard (headcount, present, on duty, hours, 14-day trend, absent list, punch log with selfies and map links), employee list (search, reset password, deactivate), CSV import, CSV export (hours summary or raw punches), work sites, and photo retention settings.
- **Per-employee report** (click any name): days present, hours, average first check-in, daily hours, and every check-in and check-out with its selfie, an embedded map (OpenStreetMap, no API key), GPS accuracy, device and IP. Pick any range up to a year; print it to PDF or download it as CSV.

Stack: Next.js 16 (App Router) on **Vercel**, with Postgres and Storage on **Supabase**.

## Where the data lives

| What | Where |
|---|---|
| Employees, sessions, check-ins, settings | Supabase Postgres, schema `hr`. RLS is on with no policies, so Supabase's public API (anon key) can't read it. |
| Selfie photos | Supabase Storage, **private** bucket `selfies`, served through Supabase's CDN. Admins get links that expire after 1 hour. Nobody else can open a photo. |

The app creates the schema, the first admin and the bucket on its first request. There are no migrations to run: when an update changes the schema, `SCHEMA_VERSION` in `lib/db.ts` goes up and the next request applies the change once.

## Privacy notice (PDPA)

`/privacy` is the employee privacy notice in English and Bahasa Malaysia, as PDPA s.7 requires. It shows the live photo retention setting. Before the first check-in, each employee sees a short notice pop-up. Its button stays locked for 10 seconds so it gets read, and only then does the phone ask for camera and location access. The server refuses check-ins until the current notice is accepted, and each employee's report shows when they accepted it. After a material change to the notice, bump `NOTICE_VERSION` in `lib/hr.ts` and everyone sees it again. The contact email is `CONTACT_EMAIL` in `app/privacy/page.tsx`.

## Work sites and data-quality flags

Under **Admin → Settings → Work sites**, add each workplace with its coordinates and a radius. Every check-in is then marked **At <site>** or **Off-site · 2.3 km from <site>**.

Check-ins that may be inaccurate get a ⚠ flag on the dashboard and in reports and exports. A flag never blocks a check-in. It means "have a look":

| Flag | When |
|---|---|
| Checked in from a computer | The browser is not a phone or tablet. Computers locate by Wi-Fi or IP address, which can be kilometres off. |
| Weak GPS / no accuracy | The phone reports accuracy worse than ±100 m, or none at all. The employee is also warned before checking in. |
| Possible fake location | The phone reports ±0 m accuracy, which real GPS never gives. |
| Stale location | The location reading was over 2 minutes old. |
| Off-site | Outside every work site's radius. |
| Impossible travel | Moved over 1 km faster than 200 km/h since the employee's previous punch. |
| Shared phone | The same browser was used by another employee. |
| Short / long shift | Checked out under 5 minutes after checking in, or a shift over 14 hours. |

All of this is reported by the phone, so a determined person can fake it. The selfie is still the strongest check.

## Auto-clean (photos and attendance records)

Under **Admin → Settings**, choose how long selfies are kept: 30, 60, 90, 180 or 365 days, a custom number of days, or forever. A Vercel Cron job (`vercel.json`) runs every night at 03:00 Malaysia time. It deletes photos older than the setting and clears expired sessions; exports show `(photo expired)` where a photo has been deleted.

HR also sets how long **attendance records** (times, hours, locations) are kept: forever (the default) or at least 365 days, so a typo can't wipe payroll history. Records past that are permanently deleted, together with their photos. Both periods appear in the privacy notice. **Clean up now** runs the cleanup immediately.

Each selfie is about 50 KB, so Supabase's free 1 GB holds roughly 20,000 photos. For example, 50 staff checking in and out every working day for 90 days comes to about 9,000 photos.

## Deploy

1. **Supabase**: create a project (region *Southeast Asia (Singapore)*). Collect:
   - `DATABASE_URL`: Connect → **Transaction pooler** string (port 6543)
   - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`: Project Settings → API (the service-role key is a server secret)
2. **Vercel**: import the repo and add the environment variables from `.env.example`. Also set `ADMIN_PASSWORD`, and `CRON_SECRET` (generate one with `openssl rand -hex 32`). Vercel uses `CRON_SECRET` to authenticate the nightly cleanup. Functions run in `sin1` (Singapore).
3. Add the domain `daema.hr.hitbox.my` in Vercel → Domains and point a CNAME to `cname.vercel-dns.com`. HTTPS is automatic, and the camera and GPS require it.
4. Open the site and sign in as `admin` with `ADMIN_PASSWORD`. The password only takes effect when the database has no admin yet (the app refuses to start without it). Change it under **Admin → Settings → Admin password**, then delete `ADMIN_PASSWORD` from Vercel.

## Develop

Requires Node 22+.

```bash
npm install
cp .env.example .env.local   # point at a Supabase project (or `supabase start` locally)
npm run dev
```

`npm test` (run after `npm run build`) unit-tests the hours and CSV logic. It then boots the app against a scratch Postgres and a fake Storage server and walks the whole API: login, import, check in and out, photos, export, retention and cron cleanup. **It drops the `hr` schema first**, so never point it at a real database.

```bash
docker run -d --name daemahr-pg -e POSTGRES_PASSWORD=test -p 54329:5432 postgres:17-alpine
TEST_DATABASE_URL=postgres://postgres:test@localhost:54329/postgres npm test
```

## Importing employees

Upload a CSV with the columns `emp_no`, `name`, and optionally `department` and `password` (Admin → Import has a template). Rows with an existing `emp_no` are updated. New employees without a password get a random one; after the import, download the **passwords CSV** to hand them out. It is shown only once, and the passwords aren't stored in readable form. Forgotten passwords are reset under Admin → Employees.

Days and times use Malaysia time (`Asia/Kuala_Lumpur`). Override it with `APP_TZ`.
