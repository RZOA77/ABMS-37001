# Ticket 05 · Policies and acknowledgements

**Status:** done on branch `feature/05-policies` (based on `main` after ticket 04). Review passed.

## Why
Every staff member must acknowledge the ABC Policy, and the organisation must be able to show who acknowledged
which version and when (ISO 37001 7.3, TRUST "Training"). Ticket 06 also needs a policy version to save with
each declaration.

## Decisions (asked 4 Dec 2026)
- **Order:** Policies is built now as ticket 05, before declarations (ticket 06). **Two-step sign-in (TOTP)**, which the
  ticket 04 notes called "ticket 05", moves to a later ticket. Its carry-forward items (authenticator set-up after
  accepting an invite; "Two-step sign-in: on/off" on user detail) go with it.
- **File storage:** the bucket provider is still TBC. Files go through one interface (`src/server/files.ts`):
  local disk in development (`FILE_STORE=local`), memory in tests, and on a deployed server uploads are refused
  with a clear message until the bucket is chosen.

## What it delivers
- **Publish** (`/policies/manage`, compliance only): choose a policy or create a new one, version number,
  effective date, PDF (checked by its first bytes, 4 MB limit), "What's changed", and "Everyone must acknowledge".
  One transaction: the PDF is stored under a random key, the version row holds the key, SHA-256 and size; the
  publish is audited. A new policy can be marked as the gifts, hospitality and donations procedure (at most one):
  its version in force is what ticket 06 saves with each declaration.
- **Versions only go forward:** a higher number, an effective date no earlier than the latest version's, and a
  first version always needs acknowledging. App checks with clear messages, and a database trigger as backstop.
- **Read and acknowledge** (`/policies`, `/policies/$policyId`, everyone): the latest version, its summary, the PDF,
  earlier versions. Acknowledging records name, version and time (audited); doing it twice changes nothing.
  Only the latest version can be acknowledged (app check under the policy's lock, plus trigger).
- **Minor versions:** a version published without "Everyone must acknowledge" keeps earlier acknowledgements valid.
  Someone counts as done when they acknowledged the latest version that needs it, or anything newer.
- **Who has acknowledged** (`getAckReport`, roles grid "Acknowledgement status"): compliance sees counts by
  department and the names of everyone outstanding; top management sees counts only; a line manager sees their
  direct reports. Only active people count. Staff, investigators and admins get 404. The management page shows
  compliance's view; the line manager and top management views get their screens in ticket 12.
- **PDF route** `GET /api/files/policy-versions/:id`: signed-in only, after the access check; never cached,
  `nosniff`. The browser never gets a storage URL.
- **Database:** `policies`, `policy_versions`, `acknowledgements`. `abms_app` may only SELECT and INSERT on them;
  triggers refuse UPDATE, DELETE and TRUNCATE for everyone, the owner included (brief rule 3).
- `src/server/actions.ts`: the `load()` / `act()` helpers from ticket 04, shared now.

## Notes
- Headless Chromium has no PDF viewer, so the embedded PDF shows blank in automated screenshots. The route itself
  was checked (200, `application/pdf`, starts with `%PDF-`; signed out: 401). PDFs are sent without a sandboxing CSP
  because Chrome's viewer refuses sandboxed documents; other file types get one.
- People invited but not yet signed in count as "hasn't acknowledged": they are active accounts.
- No sample policies are seeded: the seed has no file store. Publish one from `/policies/manage` locally.
- **Effective dates in the past are allowed on purpose** (review nit 5): when ABMS is set up, compliance records the
  policies already in force, with their real dates. A new version still can't be dated before the current one.

## Carried forward to later tickets
- **Ticket 06:** use `declarationsPolicyInForce()` to snapshot the procedure version with each declaration.
- **Ticket 12 (home pages):** "Policies to acknowledge" on each home; the line manager's team view and top
  management's summary of `getAckReport`.
- **Later (reminders):** "Remind N people" on the management page (automatic emails are a later item).
- **Deploy:** choose the bucket (R2 or S3 ap-southeast-1) and add a `FileStore` for it; until then a deployed app
  can't publish policies. Uploads are limited to 4 MB to fit Vercel's request body limit.
- **Two-step sign-in:** moved to a later ticket (above).
- **Evidence pack** (review finding 2): list acknowledgements by people deactivated since, too (the management
  report counts active people only, by design). The acknowledgement's audit event keeps the name as it was then.

## Review (different-model review, ARCHITECTURE §10)
Sonnet reviewer (`ticket-reviewer` instructions; the repo agent wasn't loaded as an agent type in this session, so its
definition was given to a Sonnet agent to follow).

**Round 1** (`494d1ac`): CHANGES NEEDED. 1 should-fix, 1 carry-forward, 3 nits.

| # | Finding | Severity | Outcome |
|---|---|---|---|
| 1 | Upload route parsed the whole body before the role check; size limit trusted Content-Length only | should-fix | **Fixed.** `publishFromRequest` checks compliance before reading a byte; `readLimitedForm` counts bytes as they arrive. Tested: non-compliance gets 404 with the body unread; an endless chunked body is stopped. |
| 2 | Acknowledgement keeps the person by id only; deactivated people drop out of every report | carry-forward | **Fixed in part:** the audit event keeps the name. Listing deactivated people's acknowledgements **carried forward to the evidence pack**. |
| 3 | Trigger compared "2" and "2.0" differently from the app | nit | **Fixed.** Padded to three parts; tested ("4.1.0" after "4.1" refused). Migration 0009 edited in place: it had reached no shared database. |
| 4 | A top manager who is also a line manager sees counts only | nit | **Answered.** First match wins (comment on `reportScope`); their team view is on their home, ticket 12. |
| 5 | Effective dates can be in the past | nit | **Answered.** Deliberate, so policies already in force can be recorded at set-up (Notes). |

**Round 2** (`921ddee`): **PASS.** All five confirmed fixed; no new findings.

**Result:** 2 rounds, final verdict **PASS**. Findings: 0 blocker, 1 should-fix (fixed), 1 carry-forward (evidence pack),
3 nits (1 fixed, 2 answered).
