# Ticket 05 · Two-step sign-in (authenticator app)

**Status:** done on branch `feature/05-two-step-sign-in` (based on `main` after ticket 04, `db85098`). Review passed (2 rounds).

## Why
A password alone is the only thing between an outsider and the registers: declarations, due diligence and,
from the whistleblowing ticket on, case content that investigators read. A guessed, reused or phished password
should not be enough. ISO 37001 asks for controls proportionate to the bribery risk, and a second factor is the
usual baseline for a system holding this kind of record. Ticket 04 left two items for this ticket: accepting an
invite should go straight on to setting up the authenticator (AcceptInvite mockup, "Step 2 of 2"), and user
detail should show "Two-step sign-in: on/off" again.

## Decisions (asked 4 Dec 2026)
The user's answers reached this session relayed by the coordinating session (the question prompt here was
interrupted). They are the four recommended options:
1. **Everyone, required.** Invites include setup. Anyone signed in without it (seeded people, people invited before
   this ticket, anyone an admin reset) can only open the setup page; every other server function refuses them.
   Nobody can turn it off for themselves.
2. **Backup codes + admin reset.** 10 one-time backup codes shown once at setup. An admin can reset someone
   else's two-step (audited, ends their sessions); never their own.
3. **No "trust this device".** A code at every sign-in. ("Keep me signed in" already keeps a session 14 days.)
4. **My profile: status + "use a new phone".** Password and a current code, then scan the new one. Change password
   and "where you're signed in" stay mockup-only.

## What it delivers
- **Authenticator app (TOTP)**: 6-digit codes, 30-second steps, one step of clock drift either way. Secrets are
  made and encrypted with Better Auth's own helpers (encrypted with `BETTER_AUTH_SECRET`), in `auth_two_factors`,
  in exactly the form Better Auth's `twoFactor` plugin reads. The QR code is drawn on the server (`qrcode`, as an
  SVG data URL: no third-party request); the key is also shown as text.
- **Who does what.** Better Auth's plugin runs only the sign-in code step (`POST /two-factor/verify-totp` and
  `/two-factor/verify-backup-code`), because that is where sessions are made. Setting up, moving to a new phone and
  admin reset are ABMS server functions (`src/server/two-factor.ts`) with our locks and audit events, because the
  plugin's enable/disable can't take them, and its enable would turn the old secret off before the new one is checked.
  The plugin's other endpoints are off (allow-list and `disabledPaths`).
- **Sign-in, step 2** (`/sign-in`): after a right password, a person with two-step on gets no session, only Better
  Auth's signed 10-minute challenge cookie. The code (or a backup code) finishes it. "Keep me signed in" carries
  through (8-hour cap when off, as ticket 03).
- **Setup page** (`/two-step-setup`): everyone without two-step is sent here from every page (root guard), and every
  server function but setup refuses them (`requireViewer()` now requires two-step on; `requireViewerForSetup()` is
  for the setup functions only). Scan, type the first code, save the 10 backup codes, continue.
- **Accept invite, Step 1 of 2 → Step 2 of 2**: setting a password now signs the person in (an ordinary Better Auth
  sign-in, rate-limited and audited) and goes straight on to the setup page.
- **My profile → Two-step sign-in: On, "Use a new phone"**: password + current code, then scan the new one. The
  current app keeps working until the new one's first code is checked; then new backup codes replace the old.
- **User detail → "Two-step sign-in: On/Off"** for admin and compliance; **"Reset two-step sign-in"** for admin, on
  others only, with a confirm step.
- **Audit events** (entity `user`): `sign_in_code_asked`, `sign_in_code_failed` (with `reason: code_reused` for a
  replay), `sign_in` with `method: password+totp | password+backup_code` (or `two_factor: setup_required` when signed
  in with a password only), `two_factor_setup_started`, `two_factor_enabled`, `two_factor_change_started`,
  `two_factor_change_failed`, `two_factor_changed`, `two_factor_reset`. Never a secret, code, URI or backup code (tested).
- **Rate limits in the database:** codes per person (10 / 15 min) and per IP (50 / 15 min), on the sign-in code
  step and on setup and change; starting a setup or change 10 / hour per person. On top of Better Auth's own: a
  challenge ends after 5 wrong codes; 10 wrong in a row lock code entry for 15 minutes.
- **Database guards** (migration 0009): `abms_app` may insert and update `auth_two_factors` but never delete it or
  change its `user_id`; two-step can't be switched on without a checked authenticator; an authenticator in use can't
  be cleared while two-step is on; `last_used_step` only moves forward while the secret stays the same.

## Done when
1. A person with two-step on who enters the right password gets no session until they enter a valid code;
   a wrong code is refused with one message, rate-limited and audited (a refusal by the rate limit itself is not
   audited: review nit 6); after 5 wrong codes the challenge ends.
2. The second-step challenge expires after 10 minutes, works once, and can't be used for a different person.
3. A code can't be used twice (replay within the same 30-second window is refused), even by two requests at once.
4. Accepting an invite goes straight on to setting up the authenticator; finishing signs the person in.
5. Setting up needs a valid first code; until then two-step is not on and the secret isn't usable to sign in.
6. User detail shows "Two-step sign-in: On/Off" to admin and compliance; only admin can reset it; reset is
   audited, ends the person's sessions, and can't be done to yourself.
7. A deactivated person can't complete step 2 even with a valid challenge started before the deactivation.
8. Every new auth endpoint is on the allow-list, audited and rate-limited; every other plugin endpoint is 404.
9. `abms_app` grants decided for every new table and column (grants test lists them); no `DELETE` added.
10. Audit events carry no secret, code, URI or backup code.
11. A person without two-step can open only the setup page; every other server function refuses them.
12. `npm test`, `npm run build`, `npx tsc --noEmit`, `npm run db:check` pass; no secret in the browser bundle.

Seen working in the browser (local Postgres, Playwright): a seeded person is sent to setup and sets it up; the next
sign-in asks for a code (wrong code refused, right one signs in); a backup code signs in; someone not set up who opens
`/profile` or `/users` lands on setup; "use a new phone" works; admin reset signs the person out; an invitee goes
Step 1 → Step 2 → their home.

## Differences from the plan
- **Setup, change and reset are ABMS code, not the plugin's endpoints** (above). Sign-in's code step is the plugin's.
- **Replay protection is ours.** Better Auth 1.7.24 accepts the same code again within its window. A before-hook
  takes the code's step first (`last_used_step`, one conditional update), so a code works once.
- **Before-hook bodies are overridden by name.** Better Auth merges a hook's returned body into the one it received,
  so leaving `trustDevice` out didn't remove it (the tests caught a trusted-device cookie being set). The hook now
  sets `trustDevice: false` and `disableSession: false` explicitly.
- **Signing in from the code step while signed in is refused**: with a session, Better Auth would treat it as a
  signed-in code check and could switch two-step on outside ABMS's setup.
- **Setup ends the person's other sessions** (sessions opened with only a password), and so does moving to a new phone.
- **The guard trigger checks "in use" on UPDATE only**: the INSERT half of an upsert fires BEFORE INSERT for a row
  that then conflicts.

## Carried forward to later tickets
- **Next feature ticket (policies, ARCHITECTURE §11 step 2), and every one after:** `requireUser(db, id)` and
  `loadCurrentUser()` don't check two-step; only `requireViewer()` does. Any new server function or route must start
  with `requireViewer()`, and anything that takes a user id another way (a background job, a server route) must call
  `requireTwoFactorOn()` too. Consider a test that every `*.functions.ts` handler starts with `requireViewer` (review
  finding 4).
- **Deploy (first deploy to Neon/Vercel):**
  - Before go-live, have at least two admins with two-step on. An admin can't reset their own, so a sole admin who
    loses their phone and backup codes can only be recovered by the database owner. Write the break-glass runbook:
    as owner, turn `users.two_factor_enabled` off, clear that person's `auth_two_factors` row, delete their sessions,
    and insert an `audit_events` row (`two_factor_reset`, actor null, `after: {by: 'database_owner', ticket: ...}`)
    by hand (review finding 2).
  - First setup is trust-on-first-use: whoever has a not-yet-enrolled person's password (or one of their sessions)
    can enrol first. End every session at deploy (`DELETE FROM auth_sessions`, as owner), so nobody carries a session
    from before into setup, and tell staff to set up two-step on their first sign-in (review finding 3).
- **Notifications ticket:** email the person when two-step is turned on, changed or reset, so an enrolment they didn't
  do is noticed (review finding 3).

## Not in this ticket
- Change password and "Where you're signed in" on My profile (still mockup).
- Microsoft sign-in (needs the pilot's Azure tenant).
- Codes by email or SMS (`otp`): an authenticator app only.
- Passkeys / security keys.
- Showing how many backup codes are left, or making new ones without moving phones.

## Notes for deploy
- The TOTP secrets and backup codes are encrypted with `BETTER_AUTH_SECRET`. Rotating that secret makes every
  authenticator stop working: rotation needs a plan first (Better Auth's `secrets` rotation, or everyone re-enrols).
- On first deploy, everyone already signed in is sent to set up two-step on their next page load.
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
