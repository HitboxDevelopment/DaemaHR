# DAEMA HR

Attendance and HR portal for DAEMA staff, meant to be served at **https://daema.hr.hitbox.my**.

- **Employees** (phone-first): sign in, then check in or check out with a front-camera selfie and GPS location, and see today's log.
- **Shifts across midnight**: a check-in less than 16 hours old is still open, so a 22:00–06:00 shift is one shift filed under the day it started. After 16 hours, an open check-in counts as forgotten and the next tap starts a new day.
- **Admins**: dashboard (headcount, present, on duty, hours, 14-day trend, absent list, punch log with selfies and map links), employee list (search, reset password, deactivate), CSV import, CSV export (hours summary or raw punches), and photo retention settings.

Stack: Next.js 16 (App Router) on **Vercel**, with Postgres and Storage on **Supabase**.

## Where the data lives

| What | Where |
|---|---|
| Employees, sessions, check-ins, settings | Supabase Postgres, schema `hr`. RLS is on with no policies, so Supabase's public API (anon key) can't read it. |
| Selfie photos | Supabase Storage, **private** bucket `selfies`, served through Supabase's CDN. Admins get links that expire after 1 hour. Nobody else can open a photo. |

The app creates the schema, the first admin and the bucket on its first request. There are no migrations to run.

## Photo auto-clean

Under **Admin → Settings**, choose how long selfies are kept: 30, 60, 90, 180 or 365 days, a custom number of days, or forever. A Vercel Cron job (`vercel.json`) runs every night at 03:00 Malaysia time. It deletes photos older than the setting and clears expired sessions. Attendance rows (times, hours and GPS) are always kept; exports show `(photo expired)` where a photo has been deleted. **Clean up now** runs the cleanup immediately.

Each selfie is about 50 KB, so Supabase's free 1 GB holds roughly 20,000 photos. For example, 50 staff checking in and out every working day for 90 days comes to about 9,000 photos.

## Deploy

1. **Supabase**: create a project (region *Southeast Asia (Singapore)*). Collect:
   - `DATABASE_URL`: Connect → **Transaction pooler** string (port 6543)
   - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`: Project Settings → API (the service-role key is a server secret)
2. **Vercel**: import the repo and add the environment variables from `.env.example`. Also set `ADMIN_PASSWORD`, and `CRON_SECRET` (generate one with `openssl rand -hex 32`). Vercel uses `CRON_SECRET` to authenticate the nightly cleanup. Functions run in `sin1` (Singapore).
3. Add the domain `daema.hr.hitbox.my` in Vercel → Domains and point a CNAME to `cname.vercel-dns.com`. HTTPS is automatic, and the camera and GPS require it.
4. Open the site and sign in as `admin` with `ADMIN_PASSWORD`. The password only takes effect when the database has no admin yet; change it later from the database if needed.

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
