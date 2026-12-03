# Ticket 01 · Project setup and data model

**Status:** done on branch `feature/01-setup-data-model` (based on `feature/clickable-screens`).

## What it delivers
- Database access: Drizzle ORM with postgres.js, one server-only client (`src/server/db/client.ts`).
- Tables: `departments`, `users` (line manager, deactivate never delete), `user_roles` (the six roles, with grant and revoke history).
- One generated migration in `drizzle/`, plus `npm run db:check`, which fails CI if `schema.ts` changed without a migration.
- Seed of the 12 sample people from the mockups, with four guards against reaching real data.
- `GET /api/health`: `{"status":"ok"}` or 503 with a reference code; cached for 5 seconds; no details leaked.
- Tests against a real Postgres (32), and a CI workflow: build, type check, migration check, tests.

## Rules the database enforces from now on
| Rule | Constraint |
|---|---|
| One account per email, whatever the case | `users_email_lower` + `users_email_key` |
| Nobody is their own line manager | `users_not_own_manager` |
| Deactivated always has a date, active never does | `users_deactivated_consistent` |
| People, departments and managers in use can't be deleted | `ON DELETE RESTRICT` foreign keys |
| A role is held at most once at a time; revoking keeps the row | `user_roles_one_current_key` (partial unique) + revoke checks |
| Department names unique, whatever the case | `departments_name_lower_key` |

## Differences from ARCHITECTURE.md (update §4 when v0.3 is merged)
- **Departments are a table**, not a text column on `users`. The mockups filter and count by department (Policy management, Users, CSV import), so a fixed list avoids "Finance" vs "finance" splits. `users.department_id` is required.
- **`user_roles` keeps history**: `id`, `granted_at`, `granted_by`, `revoked_at`, `revoked_by`. Revoking a role is an update, so ticket 02 can withhold the `DELETE` grant on every table as §5 requires.

## Review
**Reviewer:** `ticket-reviewer` (Sonnet). **Rounds:** 3 (review, re-review, then the allow-list fix from round 2). **Final verdict:** PASS WITH NOTES: no open blocker or should-fix; carry-forward items listed below.

A different model reviewed the first version (different-model review, §10), then re-reviewed the fixes and confirmed them. Findings and what was done:

| # | Finding | Outcome |
|---|---|---|
| 1 | Migration check never failed (drizzle-kit breaks on an absolute `--out` and still exits 0) | **Fixed.** Relative scratch folder; output checked; a test proves it fails on drift. |
| 2 | Scripts did nothing when the path had a space | **Fixed.** `pathToFileURL` / `fileURLToPath`; test runs from `my repo/`. |
| 3 | `.env` not read by the scripts | **Fixed.** `tsx --env-file-if-exists=.env`; `drizzle.config.ts` loads it too. |
| 4 | Seed could reach production from a laptop | **Fixed.** Runs only on a DB whose comment marks it `abms.environment=development` or `preview` (allow-list, so a new unmarked production DB is refused), and refuses any DB holding non-sample people. Tested. |
| 5 | Re-seed restored revoked roles and cleared managers | **Fixed.** Managers and roles only set for people added in that run. Tested. |
| 6 | Revoking a role needed `DELETE` | **Fixed.** Role history columns (above). |
| 13 | Health check hit the DB on every request; log lacked the error code | **Fixed.** 5-second cache; nested error code logged; connect timeout 5 s to match. |
| 14 | Lockfile churn | **Checked.** Vite, TanStack, React, Nitro and TypeScript versions unchanged. |
| 15 | Test gaps | **Fixed.** Script entry points, drift check, role FK, revoke rules, cache; comment corrected. |
| 7, 8, 10, 12 | Design points for later tickets | **Carried forward**, below. |
| 9, 11 | `updated_at` only set by Drizzle; docs vs schema | 9: covered by ticket 02's write helper. 11: recorded above. |

## Carried forward to later tickets
- **Ticket 02 (access and audit):** every access check must also require `users.active` and a role row with `revoked_at IS NULL`. Withhold `DELETE` on all tables from the app's DB role. The audit write helper also sets `updated_at`.
- **Ticket 02, role history can't be rewritten (re-review finding):** today `revoked_at` can be set back to null and `granted_by` changed. Give the app role `UPDATE (revoked_at, revoked_by)` only on `user_roles`, plus a trigger refusing any change once `revoked_at` is set. Decide whether self-grant (`granted_by = user_id`) is forbidden outside setup.
- **Ticket 03 (sign-in):** the auth library must use our `users` table and UUID ids (or keep credentials in its own table keyed by `users.id`).
- **Ticket 04 (user admin):** refuse a line manager that creates a loop (A manages B, B manages A); decide whether a user may have no current role (the seed gives everyone `staff`); when deactivating a line manager, move their pending approvals and reports as the Users screen says.

## Not done here (on purpose)
- Production database: untouched. Migrations reach it through the deploy process once ticket 02 sets the DB roles.
