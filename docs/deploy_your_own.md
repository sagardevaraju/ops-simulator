# Deploy Your Own Copy

This is for someone who wants their own hosted copy of Hold the Line on Vercel, with a Turso database for group play. Solo play needs no database: the site is static and runs the model in the browser. Both services have free plans that cover a class.

**Not yet tried end to end.** These steps follow `vercel.json`, `api/`, `src/server/http.ts` and `scripts/apply_schema.ts` as they are. No copy of this game has been hosted yet, so treat the first deploy as a test, and never test against a database a class is using.

## What the server reads

`src/server/http.ts` reads four environment variables when the first request arrives. `api/cron/clear.ts` and the routes get them from there, and `src/server/db.ts` and `src/server/auth.ts` read none themselves.

| Variable | What it is | Used by |
| --- | --- | --- |
| `TURSO_URL` | The database address, such as `libsql://<name>-<org>.turso.io`. Required: without it every room route fails with "TURSO_URL is not set" | `openDb` in `src/server/db.ts` |
| `TURSO_TOKEN` | The database auth token. Also read by `npm run db:apply` for a remote database | `openDb`, `scripts/apply_schema.ts` |
| `INSTRUCTOR_CODE` | The code an instructor gives to open a class session. Empty means no one can | `requireInstructor` in `src/server/auth.ts` |
| `CRON_SECRET` | The secret the nightly clear must be called with, as `Authorization: Bearer <secret>`. Empty means the clear always refuses | `handleClear` in `api/cron/clear.ts` |

`.env.example` lists the same four names. Keep real values out of git: `.gitignore` ignores every `.env` file except the example.

## 1. The database, on Turso

1. Create a Turso account and a database.
2. Copy its URL and create an auth token for it.
3. Apply the schema from your own machine. The script refuses a remote address unless you add `--remote`, and refuses a database built from another schema version.

```bash
TURSO_TOKEN='<token>' npm run db:apply -- 'libsql://<name>-<org>.turso.io' --remote
```

## 2. The site and functions, on Vercel

1. Import the repository as a new Vercel project. Vercel detects Vite. The build command is `npm run build` and the output directory is `dist`. The functions are `api/index.ts`, which serves every `/api/...` route through the rewrite in `vercel.json`, and `api/cron/clear.ts`.
2. Under the project's environment variables, add the four variables above for Production.
3. Deploy. `vercel.json` sets `"git": { "deploymentEnabled": false }`, so a push does not deploy. Deploy by hand from the dashboard or with the Vercel command line:

```bash
npx vercel deploy --prod
```

## 3. The nightly clear

`vercel.json` schedules `/api/cron/clear` daily at 09:00 UTC. When `CRON_SECRET` is set in the project, Vercel sends it as the bearer token on that call. The clear deletes expired sessions with their groups, members, actions, decisions, chat and codes, keeps a session that was active in its last hour, removes expired scenarios, checks that no orphan rows remain, and records its counts in `clearing_runs` for 30 days.

## 4. Check it

1. Open the deployed address. The home page, Play, Plan and Watch work with no database at all.
2. Open `#/_checks` and confirm the quick checks pass in that browser.
3. Watch the Vercel and Turso usage pages during the first class, and switch rooms off well before any free limit. Rooms are on while `rooms_on` is 1 in the one row of the `settings` table, which the schema creates. Setting it to 0, for example in the Turso shell, makes every room route refuse with `rooms_off` while solo play carries on.

The site sends a strict Content Security Policy and other security headers, set in `vercel.json`. Do not deploy during a class.
