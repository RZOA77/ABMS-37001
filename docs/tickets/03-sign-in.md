# Ticket 03 · Sign-in, sessions and password reset

**Status:** done on branch `feature/03-sign-in` (based on `main` after ticket 02).

## Why
Every server function from ticket 02 takes a user id; nothing supplies a trustworthy one yet.
This ticket makes "who is asking" come from a real session, so ticket 04 (user admin) and every
feature after it can rely on `requireUser()`.

## What it delivers
- **Better Auth** (ARCHITECTURE §1), email + password only, on our own `users` table and UUID ids.
  Its own tables, keyed by `users.id`: `auth_accounts` (password hash), `auth_sessions`, `auth_verifications`.
  Sign-up through the auth API is switched off: accounts come from setup now and from admin invites in ticket 04.
- **Sign in** (`/sign-in`): work email, password, "Keep me signed in". One message for a wrong email, a wrong
  password and a deactivated account. Back to the page the person asked for (same-site paths only).
- **Sessions:** cookie `HttpOnly`, `SameSite=Lax`, `Secure` on https. "Keep me signed in" off: cookie ends with
  the browser and the session ends after 8 hours at most. On: 14 days, renewed once a day while in use.
  A deactivated account or a revoked role takes effect on the next request (checked every time, not cached).
- **Sign out** from the app shell; the session row is removed, so the cookie is dead even if copied.
- **Reset password** (`/reset-password`): request a link (same answer whether or not the account exists),
  link valid 30 minutes and once, password at least 12 characters, all other sessions signed out.
  Reset tokens are stored hashed. Deactivated accounts get no email.
- **Mail behind one interface** (`src/server/mail.ts`). Provider still TBC: `MAIL_TRANSPORT=console` (not allowed in
  production) prints the link locally; `none` sends nothing and logs that mail is not configured.
- **Rate limits in the database** (`rate_limits`, security checklist item 4): sign-in per email and per IP,
  reset request per email and per IP, reset completion per IP. IPs are stored only as a keyed hash.
- **Origin check** on every non-GET request to the app (server functions and the auth API).
- **Route guard:** every page except sign-in, reset password, speak up, invite, `/api/health` and `/api/auth/*` needs a session;
  signed-out visitors go to sign-in and come back afterwards. Signed-in visitors land on their role's home.
- **One user per request:** server functions and server routes call `requireViewer()` (`src/server/viewer.ts`),
  which loads the session and the user once per request and reuses the answer (ticket 02 carry-forward).
  It is not middleware: every new server function must start with `requireViewer()`, as ARCHITECTURE §5 rule 4
  already says, and the reviewer checks for it.
- **Audit events** (entity `user`): `sign_in`, `sign_in_failed` (known accounts only), `sign_out`,
  `password_reset_requested`, `password_reset`. Never a password, token, link or IP.
- **Seed:** with `ABMS_SEED_PASSWORD` set, sample people without a password get that one, so the app can be tried locally.

## Done when
1. Correct email + password creates a session and lands on the person's role home; the cookie is `HttpOnly`, `SameSite=Lax`.
2. Wrong password, unknown email and deactivated account all get the same status and message.
3. "Keep me signed in" off: no cookie `Max-Age`, session expires within 8 hours. On: 14 days.
4. Deactivating a user or revoking their role is refused / reflected on their very next request.
5. Sign out removes the session; replaying the old cookie is signed out.
6. Reset request answers the same for known, unknown and deactivated emails; only an active account gets a link.
7. A reset link works once, expires after 30 minutes, needs 12+ characters, signs out all other sessions;
   the token is not stored in plain text.
8. Rate limits: the 11th sign-in attempt for one email in 15 minutes is refused, with the same answer whether or not the account exists;
   reset requests are limited too. Counters live in `rate_limits`.
9. A POST without a matching `Origin` is refused, both to the auth API and to app server functions.
10. Signed-out visit to a protected page redirects to sign-in with the page to return to; open redirects are refused.
11. Each sign-in, failed sign-in, sign-out, reset request and reset is in `audit_events`, with no secret in it.
12. `abms_app` grants decided for each new table (the grants test lists them); `DELETE` only on `auth_sessions`
    and `auth_verifications` (see "Differences" below).
13. `npm test`, `npm run build`, `npx tsc --noEmit`, `npm run db:check` pass; no secret in the browser bundle.

## Not in this ticket
- Microsoft sign-in (needs the pilot's Azure tenant): later ticket.
- Accept invite and two-step sign-in (TOTP): ticket 04, where invites are sent.
- A real mail provider: chosen at first deploy.

## Differences from the plan
- **`DELETE` on two auth tables.** Brief rule 3 (no hard deletes) is about records. Better Auth deletes a session on
  sign-out and a reset token once used; keeping them would keep live secrets around. So `abms_app` may delete from
  `auth_sessions` and `auth_verifications` only; every sign-in, sign-out and reset is in the audit trail instead.
  Every other table still has no `DELETE`.
- **No IP address or user agent stored on sessions** (PDPA, data minimisation). Rate-limit keys use a keyed hash of the IP.
- **`/invite` stays public** (review nit 7): it is where someone without an account accepts an invite. It is still
  the mockup; ticket 04 builds it and checks the invite token there.
- **Rate limit by email can lock an account for 15 minutes** (review nit 8). Anyone who knows an email can spend its
  10 attempts. Accepted for now: per-IP limits alone would let one person guess slowly from many addresses, and 15
  minutes is short. Revisit if it is abused (for example, count only failures, or add a CAPTCHA after a few).

## Carried forward to later tickets
- **Ticket 04 (user admin):** deactivating a person must also delete their `auth_sessions` rows (`abms_app` may).
  Today a deactivated person is refused on every request, but if they are reactivated, an old cookie works again
  (review finding 3). Consider the same on role revoke.
- **Deploy (first deploy to Neon/Vercel):**
  - The per-IP rate limits trust `x-real-ip` / the first `x-forwarded-for` entry, which only the platform sets on
    Vercel. Anywhere else they can be spoofed and only the per-email limit holds (review finding 5).
  - Choose the mail provider; until then `MAIL_TRANSPORT=none` and nobody can reset a password.
  - Set `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL` per environment.
- **Operations (whichever ticket adds scheduled jobs):** purge `rate_limits` rows whose window has passed, and expired
  `auth_sessions` and `auth_verifications` rows. Nothing removes them today, so random emails or IPs grow the table
  (review finding 4).

## Review
**Reviewer:** `ticket-reviewer` instructions on Sonnet (run as a general-purpose agent on Sonnet following
`.claude/agents/ticket-reviewer.md`, because the named agent type wasn't available in this session).
**Rounds:** 3. **Final verdict:** PASS (round 1: CHANGES NEEDED, round 2: CHANGES NEEDED).

| # | Finding | Severity | Outcome |
|---|---|---|---|
| 1 | "Keep me signed in" off: the 8-hour cap lived only in a second cookie; a request with the session cookie alone was refreshed to 14 days | should-fix | **Fixed.** `auth_sessions.expires_cap`, which `abms_app` can't update, plus a trigger that holds `expires_at` under it (migration 0005). Tested by replaying the token alone and by a raw 30-day update as `abms_app`. |
| 2 | `safeReturnPath` checked the input, not the normalised path: `/.//evil.example` came back as `//evil.example` | should-fix | **Fixed.** The normalised path is checked. Five dot-segment variants tested. |
| 3 | Deactivation doesn't end sessions; an old cookie works again after reactivation | carry-forward | **Carried forward to ticket 04.** |
| 4 | Nothing purges `rate_limits`, expired sessions or reset tokens | carry-forward | **Carried forward to operations.** |
| 5 | Per-IP limits trust IP headers that only Vercel sets | carry-forward | **Carried forward to deploy.** |
| 6 | Notes said middleware loads the viewer; it is `requireViewer()`, memoised per request | nit | **Fixed** (notes corrected). |
| 7 | All of `/api/` was public | nit | **Fixed.** Only `/api/health` and `/api/auth/`. `/invite` stays public (answered above). |
| 8 | Anyone can lock an email out of sign-in for 15 minutes | nit | **Answered** above: accepted trade-off. |
| N1 | `/change-password` created a fresh, uncapped 14-day session | should-fix | **Fixed.** Endpoint no longer served (see N2). |
| N2 | Better Auth endpoints ABMS didn't design for were live, with no audit or rate limit: `update-user` let anyone rename themselves | should-fix | **Fixed.** The handler serves an allow-list of five endpoints and returns 404 for the rest; Better Auth's `disabledPaths` is a second layer. Tested with 16 endpoints while signed in. |
| N3 | An omitted `rememberMe` counted as "remember" | nit | **Fixed.** Long only for an explicit `true` on sign-in. Tested. |
| N4 | PUT, PATCH, DELETE, OPTIONS on `/api/auth/*` returned the page shell (200) | nit | **Fixed.** Answered by the allow-list: 404 (403 without Origin). Checked with curl. |
