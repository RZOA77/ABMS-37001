# ABMS

Anti-bribery management system (ISO 37001 / MACC Act s17A). See `BRIEF.md` and `ARCHITECTURE.md`.

## Current state: clickable prototype

All 41 screens from the design mockups are built in TanStack Start with **sample data**.
Each screen shows the menu for one fixed role. The tour page at `/` lists every screen with
the role it is for.

Real so far: people, roles and the audit trail (tickets 01-02), **sign-in** (ticket 03):
every page except sign-in, reset password, speak up and invite needs a session, and you land
on your role's home; **user admin** (ticket 04); **policies** (ticket 05): Policies,
Read and acknowledge, and Policy management; and **declarations** (ticket 06): New declaration
and Gift limits. Publish the gifts procedure (tick "This is the gifts, hospitality and donations
procedure") before declaring.

The static mockups under `public/mockups/` are generated from the design canvas
(`design/mockups/*.dc.html` on the design branch):

```bash
python3 scripts/export_mockups.py <path-to>/design/mockups public/mockups
```
Real features are wired in ticket by ticket, following the build order in `ARCHITECTURE.md`.

## Run locally

```bash
npm install
cp .env.example .env   # then fill in DATABASE_URL and BETTER_AUTH_SECRET
npm run db:migrate
ABMS_ALLOW_SEED=1 ABMS_SEED_PASSWORD='<12+ characters>' npm run db:seed   # sample people, with that password
npm run dev   # http://localhost:3000
```

Sign in as any sample person (for example `daniel.tan@company.com.my`, a line manager) with
the seed password. With `MAIL_TRANSPORT=console`, a password reset link is printed in the
server log instead of being emailed.

### Sign-in settings

| Variable | What it is |
|---|---|
| `BETTER_AUTH_SECRET` | 32+ random characters (`openssl rand -base64 32`). Signs session cookies and keys rate-limit hashes. One per environment; never reuse production's. |
| `BETTER_AUTH_URL` | The app's public address, e.g. `https://abms.example.com.my`. Reset links point here; cookies are `Secure` when it is https. |
| `MAIL_TRANSPORT` | `console` (local only: prints emails) or `none` (default: sends nothing and logs that mail isn't set up). A real provider comes with the first deploy. |

### File storage

Policy PDFs and declaration receipts go through `src/server/files.ts`. The bucket
provider is still TBC, so for now:

| Variable | What it is |
|---|---|
| `FILE_STORE` | `local` (development only: files on this machine's disk, refused on Vercel) or `none` (default: uploads are refused with a message). |
| `FILE_DIR` | Where `local` keeps files. Default `.data/files` (git-ignored). |

`GET /api/health` returns `{"status":"ok"}` when the app can reach the database.

## Database

Postgres (Neon in Singapore) through Drizzle. The schema lives in `src/server/db/schema.ts`;
only files under `src/server/` may open a connection.

| Command | What it does |
|---|---|
| `npm run db:generate` | Writes a new SQL migration in `drizzle/` from changes to `schema.ts`. Read the SQL before committing it. |
| `npm run db:migrate` | Applies pending migrations, as `MIGRATION_DATABASE_URL` if set, else `DATABASE_URL`. |
| `npm run db:seed` | Loads the sample people. Needs `ABMS_ALLOW_SEED=1`. Refuses production (see below) and any database that already holds real people. Safe to re-run: only adds missing sample people, never undoes later changes. |
| `npm run db:check` | Fails if `schema.ts` has changes with no migration. Runs in CI. |

Never use `drizzle-kit push`. Neon branches: `production` for the live app only,
`dev` for local work and Vercel previews.

The seed runs only on a database marked as development or preview. Mark yours once
(the production database is never marked, so the seed can't run there):

```sql
COMMENT ON DATABASE abms_dev IS 'abms.environment=development';
```

### The app's database role

Migrations create a role `abms_app` that can't log in. It can read and add rows, update only
what each table needs, and never `DELETE` or `TRUNCATE` (brief rule 3). The audit trail and
revoked roles can't be changed even by the owner. The deployed app must connect as a
member of `abms_app`, never as the owner, or these limits don't apply to it.

Once per database (Neon: each branch), after `npm run db:migrate`, as the owner:

```sql
CREATE ROLE abms_app_login LOGIN PASSWORD '<generate one>' IN ROLE abms_app;
```

Then use `abms_app_login` in the app's `DATABASE_URL`, and the owner in
`MIGRATION_DATABASE_URL`. Locally you can keep using the owner for everything; the tests
always run the app code as a member of `abms_app`.

A new table needs its grants in its migration and a line in the grants test
(`tests/access-db.test.ts`), or the tests fail.

If you ran an earlier version of ticket 01 locally, drop and recreate your dev database:
the first migration was rewritten before it reached any shared database.

The `db:*` scripts and `drizzle-kit` read `.env` automatically.

## Tests

```bash
TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm test
```

Tests run against a real Postgres: each test file creates its own database and drops it after.
CI (`.github/workflows/ci.yml`) runs build, type check, migration check and tests on every pull request.

## Deploy

Vercel builds every branch as a preview. Merging to `main` deploys to production.
