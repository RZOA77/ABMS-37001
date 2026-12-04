# Ticket 05 · Two-step sign-in (authenticator app)

**Status:** built on branch `feature/05-two-step-sign-in` (based on `main` after ticket 04, `db85098`). Review: see below.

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
   a wrong code is refused with one message, rate-limited and audited; after 5 wrong codes the challenge ends.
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
