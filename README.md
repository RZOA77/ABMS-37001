# ABMS

Anti-bribery management system (ISO 37001 / MACC Act s17A). See `BRIEF.md` and `ARCHITECTURE.md`.

## Current state: clickable prototype

All 41 screens from the design mockups are built in TanStack Start with **sample data only**:
no database, no sign-in, nothing is saved. Each screen shows the menu for one fixed role.
The tour page at `/` lists every screen with the role it is for.

The static mockups under `public/mockups/` are generated from the design canvas
(`design/mockups/*.dc.html` on the design branch):

```bash
python3 scripts/export_mockups.py <path-to>/design/mockups public/mockups
```
Real features are wired in ticket by ticket, following the build order in `ARCHITECTURE.md`.

## Run locally

```bash
npm install
cp .env.example .env   # then fill in DATABASE_URL
npm run db:migrate
ABMS_ALLOW_SEED=1 npm run db:seed   # sample people from the mockups
npm run dev   # http://localhost:3000
```

`GET /api/health` returns `{"status":"ok"}` when the app can reach the database.

## Database

Postgres (Neon in Singapore) through Drizzle. The schema lives in `src/server/db/schema.ts`;
only files under `src/server/` may open a connection.

| Command | What it does |
|---|---|
| `npm run db:generate` | Writes a new SQL migration in `drizzle/` from changes to `schema.ts`. Read the SQL before committing it. |
| `npm run db:migrate` | Applies pending migrations to `DATABASE_URL`. |
| `npm run db:seed` | Loads the sample people. Needs `ABMS_ALLOW_SEED=1`. Refuses production (see below) and any database that already holds real people. Safe to re-run: only adds missing sample people, never undoes later changes. |
| `npm run db:check` | Fails if `schema.ts` has changes with no migration. Runs in CI. |

Never use `drizzle-kit push`. Neon branches: `production` for the live app only,
`dev` for local work and Vercel previews.

The seed runs only on a database marked as development or preview. Mark yours once
(the production database is never marked, so the seed can't run there):

```sql
COMMENT ON DATABASE abms_dev IS 'abms.environment=development';
```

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
