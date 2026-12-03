# Ticket 02 · Access checks and audit trail

**Status:** done on branch `feature/02-access-audit` (based on `main` after ticket 01).

## Why
Brief rules 3 and 4 have to hold before any feature table exists: every change leaves a trail
that can't be edited, nothing is ever hard-deleted, and anyone who may not see a record gets 404.
Doing this once, here, means tickets 03 onward reuse it instead of each inventing their own.

## What it delivers
- **`audit_events`** table: who (null for anonymous or setup), what entity, which action, before and
  after (jsonb), when. Insert-only, for everyone: a trigger refuses `UPDATE`, `DELETE` and `TRUNCATE`.
- **One write helper**, `audited()` (`src/server/audit.ts`): runs the change and its audit events in one
  transaction. A write with no audit event is refused and rolled back; a failed audit insert rolls back the change.
- **`updated_at` set by the database** (trigger), not only by Drizzle, so raw SQL can't skip it.
- **Access helpers** (`src/server/access.ts`): `loadCurrentUser()` accepts a person only if
  `users.active` and returns only roles with `revoked_at IS NULL`; `requireUser()`, `requireRole()`,
  `notFoundUnless()`. Not allowed always means `NotFoundError` (404), never 403.
- **Errors** (`src/server/errors.ts`): one `toErrorResponse()` turning known errors into a safe message and
  unknown ones into a generic 500 with a reference code; logs carry the error kind and code, never values.
  Zod `parseInput()` reports field paths and messages only.
- **App database role `abms_app`** (migration, `NOLOGIN`): `SELECT, INSERT` on every table; `UPDATE` only
  where a table needs it; on `user_roles` `UPDATE (revoked_at, revoked_by)` only; nothing on `audit_events`
  but `SELECT, INSERT`. No `DELETE` or `TRUNCATE` anywhere. The login user for each environment is created
  outside migrations and made a member of `abms_app` (README).
- **Role history is frozen:** a trigger refuses any change to a revoked `user_roles` row, and any change to
  `user_id`, `role`, `granted_at`, `granted_by` on a current one.
- **No self-grant:** `CHECK (granted_by IS NULL OR granted_by <> user_id)`. Null is setup (seed, first admin).
- **Reference use of all of the above** (server only, the screens come in ticket 04):
  `getUserProfile()`, `grantRole()`, `revokeRole()` in `src/server/users.ts`.

## Done when
1. `audit_events` exists; an update, delete or truncate of it fails, even for the table owner.
2. Connected as a member of `abms_app`: `DELETE` and `TRUNCATE` fail on every table; editing `audit_events` fails;
   changing anything on `user_roles` but `revoked_at`/`revoked_by` fails.
3. A test lists every table's grants for `abms_app`, so a future table without a decision fails the tests.
4. A revoked role can't be un-revoked or edited, by anyone; nobody can grant a role to themselves.
5. `audited()` writes the change and its event together; with no event, or a failing event, nothing is written.
6. `updated_at` moves on every update of `users`, including raw SQL.
7. A deactivated user, or one whose role was revoked, is refused by the access helpers.
8. Cross-role 404: a staff member asking for another person's profile gets `NotFoundError`, the same as for
   an id that doesn't exist; compliance and admin can read it; an admin can't grant themselves a role.
9. Unknown errors reach the user as a generic message with a reference code; the log line has no input values.
10. `npm test`, `npm run build`, `npx tsc --noEmit`, `npm run db:check` pass.

## Not in this ticket
- Sign-in, sessions, cookies, Origin checks: ticket 03. The access helpers take a user id; ticket 03 supplies it from the session.
- User admin screens: ticket 04.

## Carried forward to later tickets
- **Ticket 03 (sign-in):** call `requireUser()` once per request and reuse the result. It reads the user and their roles in two queries, outside a transaction; a role revoked in between is a negligible window, but loading it twice per request would widen it (review finding 4).
- **Ticket 04 (user admin):** refuse revoking the last current admin role, including your own, or decide a break-glass path. A revoked row is frozen, so only a new grant by another admin restores access (review finding 2).
- **Ticket 04 (user admin):** narrow `GRANT UPDATE ON users` to the columns the user screens edit (for example `name`, `department_id`, `manager_id`, `active`, `deactivated_at`), so a raw update can't change `email` or `id` outside `audited()`. Or add audit triggers on `users` (review finding 3).
- **Deploy (whichever ticket first deploys to Neon):** create `abms_app_login` on each branch as in the README, and point the app's `DATABASE_URL` at it. Run the migrations and create the login as the same role (on Neon, the branch owner): `abms_app` is server-wide, and a login can only be put `IN ROLE abms_app` by the role that created it or one with ADMIN OPTION on it. Until then, the database limits apply to the tests but not to a deployed app that connects as the owner.

## Differences from the plan
- `updated_at` is set by a database trigger rather than by the audit helper (ticket 01 carry-forward), so raw SQL can't skip it either.
- Self-grant: forbidden. A grant with no grantor is setup only, and the database allows it only for the table owner.

## Review
**Reviewer:** `ticket-reviewer` (Sonnet). **Rounds:** 2. **Final verdict:** PASS (round 1: CHANGES NEEDED).

| # | Finding | Severity | Outcome |
|---|---|---|---|
| 1 | The app role could insert a role with `granted_by` NULL, skipping the self-grant check | should-fix | **Fixed.** Trigger `user_roles_require_grantor`: NULL only for the table owner. Tested; the reviewer also confirmed it by hand with a non-superuser owner, as on Neon. |
| 2 | An admin can revoke the last admin role, their own included | carry-forward | **Carried forward to ticket 04.** |
| 3 | `abms_app` may update any column of `users` | carry-forward | **Carried forward to ticket 04.** |
| 4 | `loadCurrentUser` reads the user and their roles in two queries | carry-forward | **Carried forward to ticket 03.** |
| 5 | `revoked_at` came from the app server's clock | nit | **Fixed.** Uses `clock_timestamp()`. |
| 6 | The target-is-active check in `grantRole` ran outside the transaction | nit | **Fixed.** Checked inside, with `FOR SHARE`. |
| – | Deploy: `abms_app` is server-wide; the role that creates it must create the login | note | **Recorded** under the deploy carry-forward. |
