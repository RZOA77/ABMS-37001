# Ticket 05 · Two-step sign-in (authenticator app)

**Status:** done on branch `feature/05-two-step-sign-in` (PR #6). After the user tried the preview, two-step sign-in
became optional (decision 1, changed 4 Dec 2026) and "Try as…" was added for the preview site (decision 5). Review
passed: 6 rounds, final verdict PASS.

## Why
A password alone is the only thing between an outsider and the registers: declarations, due diligence and,
from the whistleblowing ticket on, case content that investigators read. A second factor lets anyone who wants it
make a guessed, reused or phished password not enough. Ticket 04 left two items for this ticket: going from an
invite to authenticator setup, and showing "Two-step sign-in: on/off" on user detail again.

## Decisions (asked 4 Dec 2026)
The user's answers reached this session relayed by the coordinating session (the question prompt here was
interrupted). They were the four recommended options; decision 1 was changed the same day.
1. ~~**Everyone, required.**~~ **Changed 4 Dec 2026, after trying the preview.** The user said: "sign in is too
   complicated. no need QR code, keep it simple." Asked to choose, they picked **"Optional for everyone"**: everyone
   signs in with email + password; anyone who wants extra safety turns on the authenticator (QR code) in My profile;
   nobody is forced. A person with two-step on still gets the code step at sign-in.
2. **Backup codes + admin reset.** 10 one-time backup codes shown once at setup. An admin can reset someone
   else's two-step (audited, ends their sessions); never their own.
3. **No "trust this device".** A code at every sign-in. ("Keep me signed in" already keeps a session 14 days.)
4. **My profile.** Was: status + "use a new phone". With decision 1 changed: "Turn on two-step sign-in" when off;
   "Use a new phone" and "Turn off" when on. Change password and "where you're signed in" stay mockup-only.

5. **Added 4 Dec 2026: "Try as…" sign-in on the preview site only.** The user said: "make my apps no need sign in, by
   user and straight to the contents". Told the risk for live data, they chose **"Pick-a-person, preview only"**: on the
   preview/test site, the sign-in page lists the sample people; pick one (for example Siti Aminah, admin) and you're
   straight in, no password, no QR. The live site keeps email + password.

What the change to decision 1 removed: the forced setup page (`/two-step-setup`), the root-guard redirect, `requireViewer()`
refusing people without two-step, `TwoFactorSetupRequiredError`, and the invite's forced "Step 2 of 2".

## What it delivers
- **Authenticator app (TOTP)**, optional: 6-digit codes, 30-second steps, one step of clock drift either way. Secrets
  are made and encrypted with Better Auth's own helpers (encrypted with `BETTER_AUTH_SECRET`), in `auth_two_factors`,
  in exactly the form Better Auth's `twoFactor` plugin reads. The QR code is drawn on the server (`qrcode`, as an
  SVG data URL: no third-party request); the key is also shown as text.
- **Who does what.** Better Auth's plugin runs only the sign-in code step (`POST /two-factor/verify-totp` and
  `/two-factor/verify-backup-code`), because that is where sessions are made. Turning on, moving to a new phone,
  turning off and admin reset are ABMS server functions (`src/server/two-factor.ts`) with our locks and audit events,
  because the plugin's enable/disable can't take them, and its enable would turn the old secret off before the new one
  is checked. The plugin's other endpoints are off (allow-list and `disabledPaths`).
- **Sign-in, step 2** (`/sign-in`), only for people with two-step on: after a right password there is no session, only
  Better Auth's signed 10-minute challenge cookie. The code (or a backup code) finishes it. "Keep me signed in"
  carries through (8-hour cap when off, as ticket 03). Everyone else signs in with the password, as before.
- **My profile → Two-step sign-in: Off / On.**
  - Off: **"Turn on two-step sign-in"**: password, scan, first code, save the 10 backup codes.
  - On: **"Use a new phone"**: password + current code, then scan the new one; the current app keeps working until the
    new one's first code is checked; new backup codes replace the old.
  - On: **"Turn off"**: password + current code. Clears the authenticator and backup codes and ends the person's other
    sessions.
- **Accept invite**: setting a password now signs the person straight in (an ordinary Better Auth sign-in,
  rate-limited and audited) and lands them on their home. No forced step 2.
- **"Try as…" on the preview site** (decision 5, `src/server/preview-sign-in.ts`): the sign-in page lists the active
  sample people (seed-data emails) without two-step on; picking one signs in as them through Better Auth
  (`POST /api/auth/sign-in/preview-pick`, on the allow-list). Fails closed: on only when the deployment is a Vercel
  preview (`VERCEL_ENV=preview`) or local dev (`NODE_ENV=development` off Vercel) **and** the database's comment says
  `abms.environment=development` or `preview` (the seed's guard), checked on every request. Anything else, the list
  is not shown and the endpoint is 404. A non-sample, unknown or deactivated email is 404; someone with two-step on is
  refused. The session is the 8-hour kind ("keep me signed in" off), audited as `sign_in` with
  `method: preview_pick`, and rate-limited under the same keys as the password sign-in. The email + password form
  stays on the same page.
- **User detail → "Two-step sign-in: On/Off"** for admin and compliance; **"Reset two-step sign-in"** for admin, on
  others only, with a confirm step. After a reset the person signs in with the password alone.
- **Audit events** (entity `user`): `sign_in_code_asked`, `sign_in_code_failed` (with `reason: code_reused` for a
  replay), `sign_in` with `method: password | password+totp | password+backup_code`, `two_factor_setup_started`,
  `two_factor_setup_failed`, `two_factor_enabled`, `two_factor_change_started`, `two_factor_change_failed`,
  `two_factor_changed`, `two_factor_off_failed`, `two_factor_disabled`, `two_factor_reset`. Never a secret, code, URI
  or backup code (tested).
- **Rate limits in the database:** codes per person (10 / 15 min) and per IP (50 / 15 min), on the sign-in code
  step, on finishing setup, moving phones and turning off; starting a setup or change 10 / hour per person. On top
  of Better Auth's own: a challenge ends after 5 wrong codes; 10 wrong in a row lock code entry for 15 minutes.
- **Database guards** (migration 0009, unchanged by the rework): `abms_app` may insert and update `auth_two_factors`
  but never delete it or change its `user_id`; two-step can't be switched on without a checked authenticator; an
  authenticator in use can't be cleared while two-step is on; `last_used_step` only moves forward while the secret
  stays the same. No new migration in the rework.

## Done when
1. A person with two-step on who enters the right password gets no session until they enter a valid code;
   a wrong code is refused with one message, rate-limited and audited (a refusal by the rate limit itself is not
   audited: review nit 6); after 5 wrong codes the challenge ends.
2. The second-step challenge expires after 10 minutes, works once, and can't be used for a different person.
3. A code can't be used twice (replay within the same 30-second window is refused), even by two requests at once.
4. Accepting an invite signs the person straight in, to their home; no code is asked (they have no authenticator).
5. Turning on needs the password and a valid first code; until then two-step is not on and the secret isn't usable
   to sign in.
6. User detail shows "Two-step sign-in: On/Off" to admin and compliance; only admin can reset it; reset is
   audited, ends the person's sessions, and can't be done to yourself.
7. A deactivated person can't complete step 2 even with a valid challenge started before the deactivation.
8. Every new auth endpoint is on the allow-list, audited and rate-limited; every other plugin endpoint is 404.
9. `abms_app` grants decided for every new table and column (grants test lists them); no `DELETE` added.
10. Audit events carry no secret, code, URI or backup code.
11. Two-step is optional: without it, a password alone signs in and every page works. Turning it off needs the
    password and a current code, clears the authenticator and backup codes, ends other sessions, and is audited;
    afterwards the password alone signs in, and it can be turned on again.
12. `npm test`, `npm run build`, `npx tsc --noEmit`, `npm run db:check` pass; no secret in the browser bundle.
13. "Try as…" works only on a preview / local dev with a database marked development or preview: production, an
    unmarked or production-marked database, a non-sample, unknown or deactivated email all get no list and a 404 with
    no session; a person with two-step on is refused; a pick makes an 8-hour session audited as `preview_pick` and is
    rate-limited.

Seen working in the browser (local Postgres, Playwright), after the rework: a person without two-step signs in with
the password; turns it on in My profile (wrong password refused; scan; first code; backup codes); the next sign-in
asks for a code; turning it off signs out their other device; an invitee lands on their home after setting a password.
Before the rework, the same run also covered the backup-code sign-in, a wrong code, moving to a new phone and admin
reset, which the rework didn't change.

## Differences from the plan
- **Setup, change, turn-off and reset are ABMS code, not the plugin's endpoints** (above). Sign-in's code step is the
  plugin's.
- **Turning on needs the password** (decision 4 didn't say). Optional two-step is turned on from an existing session,
  which may be a 14-day "keep me signed in" one; without the password, someone at a borrowed or unlocked computer could
  put their own phone on the account and lock its owner out.
- **Replay protection is ours.** Better Auth 1.7.24 accepts the same code again within its window. A before-hook
  takes the code's step first (`last_used_step`, one conditional update), so a code works once.
- **Before-hook bodies are overridden by name.** Better Auth merges a hook's returned body into the one it received,
  so leaving `trustDevice` out didn't remove it (the tests caught a trusted-device cookie being set). The hook now
  sets `trustDevice: false` and `disableSession: false` explicitly.
- **Signing in from the code step while signed in is refused**: with a session, Better Auth would treat it as a
  signed-in code check and could switch two-step on outside ABMS's setup.
- **Turning on, moving phones and turning off each end the person's other sessions.**
- **The guard trigger checks "in use" on UPDATE only**: the INSERT half of an upsert fires BEFORE INSERT for a row
  that then conflicts.

## Carried forward to later tickets
- **Deploy (first deploy to Neon/Vercel):** an admin can't reset their own two-step. An admin who turned it on and
  loses both phone and backup codes needs another admin, or the database owner. Have two admins before go-live, and
  write the break-glass runbook: as owner, turn `users.two_factor_enabled` off, clear that person's `auth_two_factors`
  row, delete their sessions, and insert an `audit_events` row (`two_factor_reset`, actor null,
  `after: {by: 'database_owner', ticket: ...}`) by hand (review finding 2).
- **Whistleblowing ticket (ARCHITECTURE §11 step 6):** with two-step optional, an investigator (who reads case
  content) or an admin is protected by a password alone unless they opt in. Decide with the pilot whether two-step is
  required for those roles; the code step, guards and audit already support it (round 3 finding 1).
- **Notifications ticket:** email the person when two-step is turned on, changed, turned off or reset, so a change
  they didn't make is noticed (review finding 3).
- **Deploy, go-live checklist ("Try as…", round 5 findings 1–2):**
  - Vercel Deployment Protection on for previews is required, not just recommended: without it, anyone with a preview
    URL can pick the sample admin and, if the Preview environment has real mail credentials, send ABMS-branded
    invite emails to any address. Use no mail credentials (or a sandbox mailer) on the Preview environment.
  - The production database must never carry the `abms.environment=development|preview` marker (check after any
    restore or branch made from `dev`). Optional hardening if wanted: also refuse when the database holds people who
    are not sample data (the seed's own check), or require an opt-in env var set only on Vercel Preview.
- Review finding 4 (`requireUser` doesn't enforce two-step) no longer applies: two-step is optional, so nothing
  needs enforcing beyond the sign-in code step. Finding 3's "end every session at deploy" no longer applies either:
  nobody is made to enrol, so there is no first-enrolment race at deploy.

## Not in this ticket
- Change password and "Where you're signed in" on My profile (still mockup).
- Microsoft sign-in (needs the pilot's Azure tenant).
- Codes by email or SMS (`otp`): an authenticator app only.
- Passkeys / security keys.
- Showing how many backup codes are left, or making new ones without moving phones.
- Making two-step required for some roles (revisit with the pilot's compliance officer if wanted).

## Notes for deploy
- **"Try as…" on previews:** anyone who can open a preview URL can sign in as any sample person, admin included. The
  preview's data must stay sample data, and turning on Vercel Deployment Protection for previews (so only the team
  can open them) is recommended. Production is never affected: there `VERCEL_ENV=production` turns it off, and the
  production database must not carry the `development`/`preview` marker either. No env var to set: Vercel sets
  `VERCEL_ENV` itself.
- The TOTP secrets and backup codes are encrypted with `BETTER_AUTH_SECRET`. Rotating that secret makes every
  authenticator stop working: rotation needs a plan first (Better Auth's `secrets` rotation, or everyone re-enrols).
- `npm audit` reports moderate/critical advisories in dev tooling (vitest, esbuild, tinypool); none are in packages
  this ticket added (`qrcode`, `@better-auth/utils`, which better-auth already used and is now pinned directly).

## Review (different-model review, ARCHITECTURE §10)
`ticket-reviewer` agent (`.claude/agents/ticket-reviewer.md`, Sonnet), loop as in `CLAUDE.md`.

**Round 1** (`af6417c`): CHANGES NEEDED. 0 blocker, 1 should-fix, 3 carry-forward, 4 nits. All checks passed
(186 tests, build, tsc, db:check); no secret in the browser bundle.

| # | Finding | Severity | Outcome |
|---|---|---|---|
| 1 | `acceptInviteFn`'s sign-in after accepting (cookie forwarding, `signedIn`, swallowed refusal) was untested; done when 4 rested on the manual browser run | should-fix | **Fixed.** Moved into `acceptInviteAndSignIn()` (`src/server/invite-sign-in.ts`); the server function only forwards its cookies. Tests: the cookie signs the person in with a setup-only session and a `sign_in` event with `two_factor: setup_required`, then setup completes; a rate-limited sign-in still makes the account with `signedIn: false` and no cookie; a bad link signs nobody in. `signedIn` now means a session cookie actually came back. |
| 2 | A sole admin who loses phone and backup codes can't be recovered in the app | carry-forward | **Carried forward to deploy:** two admins before go-live, and a written break-glass runbook (above). |
| 3 | First enrolment is trust-on-first-use; a pre-deploy session could enrol | carry-forward | **Carried forward to deploy** (end all sessions at deploy) **and the notifications ticket** (email on enable/change/reset). |
| 4 | `requireUser(db, id)` doesn't enforce two-step; only `requireViewer()` does | carry-forward | **Carried forward to the next feature ticket and every one after** (above). |
| 5 | The "5 wrong codes" test accepted either of two messages and any 4xx | nit | **Fixed.** Asserts the 6th try is 400 `TOO_MANY_WRONG_CODES` with no session cookie, and the 7th is 401 `SIGN_IN_EXPIRED` (the challenge is gone). |
| 6 | A code attempt refused by the rate limit isn't audited | nit | **Answered.** Deliberate, as for ticket 03's password limits: once limited, every further request would add a row, so an attacker could flood the trail. The wrong codes that led to the limit are each audited. Done when 1 now says so. |
| 7 | A right code's step is used up before Better Auth's own checks; if Better Auth then refuses (lockout, a reset racing), the person waits for the next code | nit | **Answered.** Accepted: taking the step first is what makes two requests with the same code safe, and the cost is at most 30 seconds in a case that is already a refusal. |
| 8 | If the response after setup is lost, the backup codes are never seen | nit | **Answered.** Two-step is on, so the person signs in with their app and uses My profile → "Use a new phone" (with the same phone), which issues a fresh set. Showing remaining codes / new codes on their own stays out of scope (decision 4). |

**Round 2** (`9dc9419`): **PASS.** Findings 1 and 5 confirmed fixed (the reviewer tried the new tests against a
dropped cookie and a wrong flag); 2, 3, 4 accepted as carried forward; 6, 7, 8 answers accepted. No new findings.
189 tests, build, tsc and db:check pass; no secret, `otpauth://` or two-step table name in the browser bundle.

**Result:** 2 rounds, final verdict **PASS**. Findings: 0 blocker, 1 should-fix (fixed), 3 carry-forward (deploy,
notifications ticket, every later feature ticket), 4 nits (1 fixed, 3 answered).

**Round 3** (`386bc22`, the rework to optional two-step): **PASS WITH NOTES.** 0 blocker, 0 should-fix,
1 carry-forward, 2 nits. 192 tests, build, tsc and db:check pass; no leftover reference to the removed setup gate.
Earlier fixes still hold; round 1 findings re-assessed under the new decision as in "Carried forward" above.

| # | Finding | Severity | Outcome |
|---|---|---|---|
| R3-1 | With two-step optional, investigator and admin can be password-only | carry-forward | **Carried forward to the whistleblowing ticket** (above): decide with the pilot whether it is required for those roles. The user chose optional for everyone; this is not changed here. |
| R3-2 | Turning on (and moving phones) signs out other devices, but only "Turn off" said so | nit | **Fixed.** One line of copy on the "Turn on" and "Use a new phone" forms. |
| R3-3 | No test for: `startSetup`'s 10-an-hour limit; turn-off's "already off" 409; signed-out callers of the new server functions | nit | **Fixed** for the limit (11th start is a 429). **Answered** for the rest: turn-off checks the code against a verified authenticator before the "already off" check, so a person with two-step off is refused with the password-or-code message (the 409 is only reachable in a race with a reset, under the row lock); the server-function wrappers need a live request context and stay checked by reading, as in ticket 04, and each starts with `requireViewer()` / `requireViewerSession()`, which throw `UnauthenticatedError` (tested in tickets 02–03). |

**Round 4** (`6b9465d`): **PASS.** R3-2 and R3-3 confirmed (the reviewer checked the turn-off claim against the code);
R3-1 recorded. 193 tests, build, tsc and db:check pass. No new findings.

**Result for the optional-two-step rework:** rounds 3–4, final verdict **PASS**. 1 carry-forward (whistleblowing
ticket), 2 nits (1 fixed + 1 fixed/answered).

**Round 5** (`3933b73`, "Try as…" on the preview site): **PASS WITH NOTES.** 0 blocker, 0 should-fix,
2 carry-forward, 2 nits. 202 tests, build, tsc and db:check pass; no sample email or marker string in the browser
bundle. The reviewer could not turn it on in production, get a session for a non-sample or two-step person, get an
uncapped session, or bypass the database marker.

| # | Finding | Severity | Outcome |
|---|---|---|---|
| R5-1 | A public preview URL lets anyone pick the sample admin and, with real mail credentials, send invite emails | carry-forward | **Carried forward to deploy** as a go-live checklist item: Deployment Protection on previews, no real mail credentials on Preview (above). |
| R5-2 | The database marker is the only fence if a production database ever carried it and a preview pointed at it | carry-forward | **Carried forward to deploy** (above): check the marker after restores and branches; optional extra checks listed. Needs two operator mistakes; on Vercel production `VERCEL_ENV` already turns it off. |
| R5-3 | When off, the endpoint still counted rate-limit hits before answering 404 | nit | **Fixed.** The before hook checks "on" first and answers 404 without writing; the production test asserts `rate_limits` stays empty. |
| R5-4 | The two-step refusal (400) differs from the 404s | nit | **Answered.** Deliberate: it is only reachable for sample people on a preview, and tells the tester why that person can't be picked. |

**Round 6** (`566dada`): **PASS.** R5-3 confirmed fixed (the test would fail if the order were reverted); R5-1, R5-2
recorded; R5-4 answer accepted. 202 tests, build, tsc and db:check pass. No new findings.

**Overall result:** 6 rounds, final verdict **PASS**. All rounds together: 0 blocker; 1 should-fix (fixed);
6 carry-forward (deploy ×3 with a go-live checklist, notifications ticket, whistleblowing ticket, plus one that no
longer applies after decision 1 changed); 8 nits (4 fixed, 4 answered).
