# Ticket 04 · User admin and invites

**Status:** done on branch `feature/04-user-admin` (based on `main` after ticket 03). Review passed.

## Why
People and roles exist only from the seed. An admin needs to add people, keep their department, line manager and
roles right, and switch off someone who leaves, without ever deleting them (brief rule 3). Four items were carried
forward to this ticket from tickets 01–03.

## Decisions (asked 3 Dec 2026)
- **Two-step sign-in (TOTP):** its own ticket, next (ticket 05). The "Two-step sign-in" lines are taken off the screens until then.
- **CSV import:** a later ticket. The Users screen's "Import CSV" page stays a mockup.
- **Everyone keeps `staff`:** it can't be revoked; a person loses access only by being deactivated.
- **Last admin:** revoking or deactivating the last active admin is refused. Recovery is by the database owner (setup), not by a break-glass screen.

## What it delivers
- **Users list** (`/users`): real people, with department, line manager, roles and status (Active, Invited, Deactivated);
  search and status filter. Admin and compliance can open it (roles grid: admin R C U, compliance R). Everyone else gets 404.
- **User detail** (`/users/$userId`): admin edits name, department, line manager and roles in one save, one transaction,
  one audit event per change. Compliance sees the same page read-only. Shows last sign-in (from the audit trail).
- **Deactivate / reactivate:** deactivating ends every session at once (deletes their `auth_sessions` rows), cancels open
  invites, and moves their direct reports to the deactivated person's own line manager (or to none, so their
  declarations go to compliance), each move audited. Reactivating doesn't bring old sessions back.
- **Invite** (`/users/invite`): admin enters name, work email, department, line manager and extra roles. The person is
  created with `staff` plus those roles and no password, and gets an email with a link that works once and expires after 5 days.
  Admin can resend (the older link stops working) while the person has no password yet.
- **Accept invite** (`/invite?token=…`): shows the email and who invited them; sets a password (12+ characters); then
  sign in. Token stored only as a SHA-256 hash; rate-limited per IP; refused if expired, used, replaced, or the account
  was deactivated.
- **Send password reset link** from user detail (admin), through the same Better Auth flow and limits as `/reset-password`.
- **My profile** (`/profile`): the signed-in person's real name, email, department, manager and roles.

## Carried forward, handled here
1. Ticket 01: refuse a line manager that creates a loop → app check with a clear message, plus a database trigger.
2. Ticket 01: may a user have no current role → no: `staff` can't be revoked (app check and trigger).
3. Ticket 01: deactivating a line manager moves their reports → done; their pending approvals move in the declarations
   ticket, which doesn't exist yet (carried forward again, below).
4. Ticket 02: refuse revoking the last admin, own included → app check under a lock, plus a deferred database trigger.
5. Ticket 02: narrow `UPDATE` on `users` → `abms_app` may update only `name`, `department_id`, `manager_id`, `active`,
   `deactivated_at`, `updated_at`. `email` and `id` can't change.
6. Ticket 03: deactivation deletes the person's sessions → done. Not on revoking a role: roles are reloaded on every
   request (ticket 03), so a revoked role stops working at once without signing the person out of everything else.

## Done when
1. Admin sees the real Users list; compliance sees it read-only; staff, line managers, investigators and top management get 404 from every user-admin server function.
2. Admin edits name, department, manager and roles in one save; each change is one audit event; nothing is written if any part fails.
3. A line manager loop (A→B→A, or longer) is refused with a clear message, by the app and by the database.
4. `staff` can't be revoked; an admin can't grant themselves a role.
5. The last active admin can't be revoked or deactivated, including by themselves, even with two admins acting at once.
6. Deactivating ends the person's sessions at once, cancels open invites, moves their direct reports up a level, and is audited; reactivating doesn't revive an old cookie.
7. Invite creates the person with `staff` + chosen roles, no password, and sends one email with a 5-day, single-use link; the token is stored hashed; a duplicate email is a clear 409.
8. Accepting sets a password (12+), marks the invite used, and the person can then sign in; an expired, used, replaced or deactivated invite is refused with one message; acceptance is rate-limited.
9. `abms_app` can't update `users.email` or `users.id`; grants decided for `user_invites` (grants test lists them); no `DELETE` added except sessions on deactivation (already allowed).
10. `npm test`, `npm run build`, `npx tsc --noEmit`, `npm run db:check` pass; no secret in the browser bundle.

## Differences from the plan
- **Email can't be edited** (the mockup had it as a text box). It is how the person signs in; changing it needs a
  verified flow. The column grant makes it impossible for the app anyway.
- **"Invited" means "no password yet"**, whether or not the link is still valid. The detail page says if it expired.
- **User-admin writes take turns.** Every write takes two advisory locks (`abms.manager_tree`, then `abms.admins`) before
  any row lock, then re-checks that the acting admin is still an active admin. The first version deadlocked when two
  admins revoked each other (each held the other's `users` row while the foreign-key checks on `revoked_by` and the
  audit actor needed it), and an admin revoked mid-request could finish acting on old rights. Both are tested.
- **The last-admin trigger runs straight away, not at commit.** A deferred trigger's error at an implicit commit is
  dropped by postgres-js: the change rolls back but the caller sees success. Found by the tests; the trigger is now an
  ordinary row trigger under the same lock, so it still sees other transactions' committed changes.
- **The invite page loads with POST**, not GET: the lookup counts against the rate limit (a write), and the token stays
  out of query strings in request logs. The page itself has `referrer: no-referrer`.
- **Reports move up a level** when their line manager is deactivated. The mockup said "pending approvals move to their
  manager"; there are no approvals yet (below).
- **"Import CSV" and "Two-step sign-in"** are taken off the user screens until their tickets. My profile shows only the
  record; its email preferences and security buttons come with notifications and two-step sign-in.

## Carried forward to later tickets
- **Declarations (gifts register):** when a line manager is deactivated, their pending approvals go to the person their
  reports now report to (or compliance), as the Users screen says. Today only the reporting line moves.
- **Ticket 05 (two-step sign-in):** accepting an invite should go straight on to setting up the authenticator, as in
  the AcceptInvite mockup; and show "Two-step sign-in: on/off" on user detail again.
- **CSV import ticket:** reuse `inviteUser()` per row, in one transaction per row, so each person is audited the same way.
- **Deploy:** the invite failure limit is per IP; requests without `x-real-ip`/`x-forwarded-for` share one `unknown`
  bucket. True on Vercel only (same as ticket 03's note on per-IP limits).

## Review (different-model review, ARCHITECTURE §10)
Sonnet reviewer (`ticket-reviewer` instructions; the repo agent wasn't loaded in this session, so its definition was given
verbatim to a Sonnet agent).

**Round 1** (`0de4b24`): CHANGES NEEDED. 2 should-fix, 3 carry-forward, 4 nits.

| # | Finding | Severity | Outcome |
|---|---|---|---|
| 1 | A sign-in racing a deactivation could leave a session row that works again after reactivation | should-fix | **Fixed.** Reactivation deletes the person's sessions too. Tested with a leftover session row. |
| 2 | Name, department and manager changes were one audit event, not one per change | should-fix | **Fixed.** One `update` event per field. Test checks each. |
| 3 | Invite rate limit (30/h per IP, counting every lookup) would lock out an office onboarding together | carry-forward | **Fixed here instead.** Only links that fail count (20/h per IP); working links are free. Tested both ways. The `unknown`-IP bucket is a deploy note (above). |
| 4 | "Forgot password" lets an invitee set a password without the invite | carry-forward (unverified) | **Fixed here instead.** Confirmed in Better Auth's source (it creates the password). Reset links now go only to active people who already have a password. Tested. |
| 5 | Pending approvals don't move when a manager is deactivated | carry-forward | Already carried forward to the declarations ticket. |
| 6 | Admin's reset-link event written before the send | nit | **Fixed.** Recorded after a successful send; a failed send leaves no event. Tested. |
| 7 | Rate-limit refusal returned 400 | nit | **Fixed.** 429. |
| 8 | Signed-out accepts took the admin locks before checking the token | nit | **Fixed.** Token checked first, without locks; locks only once an open invite is found, then looked up again. |
| 9 | An email Zod accepts but the database's shape check refuses would be a 500 | nit | **Fixed.** Mapped to the same "enter a work email" message. |
| Test gaps | Function layer untested; deactivated branch in accept never hit; no-DELETE not asserted | — | Edit-form options moved into `getUserDetail()` and tested (none for compliance). The deactivated branch now has its own test. No-DELETE: the grants test already asserts the exact privilege list per table, which has no DELETE on `users`, `user_roles` or `user_invites`. The server-function wrappers stay checked by reading: they need a live request context. |

**Round 2** (`589fddc`): **PASS WITH NOTES.** All round 1 findings marked fixed (5 stays carried forward). 2 new nits:

| # | Finding | Severity | Outcome |
|---|---|---|---|
| A | Reset link: if the admin's audit insert failed after the email went out, the trail would lack who asked | nit | **Answered.** Sending first is the better order (no false "sent"); Better Auth's own `password_reset_requested` event is still written. Comment added in `sendResetLink`. |
| B | Invite failure limit: callers without IP headers share one `unknown` bucket | nit | **Answered.** Only reachable off Vercel; already a deploy note under "Carried forward". |

**Result:** 2 rounds, final verdict **PASS WITH NOTES**. Findings: 0 blocker, 2 should-fix (fixed), 3 carry-forward
(2 fixed here instead, 1 carried to the declarations ticket), 6 nits (4 fixed, 2 answered).

## Not in this ticket
- Two-step sign-in (TOTP): ticket 05.
- CSV import of users: later ticket.
- Creating or renaming departments: later (the seed and setup create them).
- Changing a person's email: not offered. Email is how they sign in; changing it needs its own verified flow.
