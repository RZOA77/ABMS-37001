# Ticket 06 · Submit a declaration with limit rules

**Status:** done on branch `feature/06-declarations` (based on `feature/05-policies`). Review passed (PASS WITH NOTES).

## Why
Declaring gifts, hospitality and donations is the core everyday task for staff (brief story 2), and the
register must show what limit and policy applied when each was made (ARCHITECTURE §3, question 5).

## Decisions (asked 4 Dec 2026)
- **Limits:** hospitality RM 300 per person per occasion, gifts RM 100 each, top management also approves above
  RM 2,000 (the Gift limits mockup's values). Set by migration 0011 as the first limits row; compliance changes them.
- **Donations and sponsorships:** always compliance, then top management, whatever the value.
- **Receipts:** go through the file-storage interface from ticket 05 (local disk in development); the real bucket
  comes when the provider is chosen.
- **Order:** ticket 05 (Policies) was built first, so each declaration can point at a procedure version.
- **Hospitality headcount** (decided 4 Dec 2026, after review finding 8): hospitality asks the number of people
  (including the declarant) and who attended. The limit is checked per person (value > limit × headcount, no
  rounding); the RM 2,000 second approval stays on the total. Both are saved, can't be changed, and only
  hospitality has them (CHECK `declarations_headcount_by_type`). The headcount goes in the audit trail; who attended
  stays in the record only, like the description. Gifts stay "each"; donations have no limit.

## What it delivers
- **Gift limits** (`/settings/limits`, compliance only; others 404): hospitality, gift and second-approval amounts,
  with a required reason. Each change is a new `gift_limits` row (append-only, audited with before and after);
  the latest is in force. Second approval can't be below either limit; an unchanged save is refused.
- **Routing** (`src/lib/declaration-route.ts`, one pure function shared by the form preview and the server):
  - donation → compliance, then top management;
  - gift or hospitality at or below its limit → **noted**, no approval;
  - above the limit → line manager; no line manager → compliance;
  - public official → compliance as well, whatever the value;
  - above the second-approval amount → top management as well, last.
- **New declaration** (`/declarations/new`, everyone): type, given/received, counterparty, public official, date
  (within a year of today), value in ringgit (parsed to sen without floating point, up to RM 10 million),
  description, business reason, optional receipt (PDF, JPEG or PNG by its first bytes, 4 MB). The live "Limit
  check" shows the route; the server works it out again and stores it. Reference `D-0001`.
- **Snapshots:** each declaration stores the limits row, the one limit that applied (none for donations), the
  second-approval amount, and the procedure version in force that day (`declarationsPolicyInForce`). A limit change
  applies to new declarations only (tested). If no procedure is in force, declaring is refused with a message
  to tell compliance.
- **Emails:** the first approver (the line manager, or every compliance officer / top manager other than the
  declarant) gets a short email with a link and no detail. Best effort; the declaration stands if mail fails.
- **Receipts:** `attachments` row (key, type, size, SHA-256, uploader), audited. `GET /api/files/attachments/:id`
  for the declarant, compliance, the declarant's current line manager or the one it is routed to, and top
  management when it is routed to them. Everyone else 404.
- **Ticket 04 carry-forward:** deactivating a line manager moves their pending approvals to the manager above them,
  or, with nobody above, turns the line-manager step into compliance (order kept). Each move is audited.
- **Database:** `gift_limits`, `declarations`, `attachments`. `abms_app` may SELECT and INSERT, and UPDATE only
  `line_manager_id` and `approval_steps` on declarations. Triggers: limits and attachments are append-only; a
  declaration's content and snapshots can never change and it can only be rerouted while pending; nobody can
  delete or truncate (owner included). Checks: status matches the steps, the line-manager step has a line manager,
  nobody is their own line manager, money is positive integer sen.
- The `submit`/`upload` routes read the form with ticket 05's size-limited reader after the sign-in check; the
  declaration form is validated before the receipt is read.

## Notes
- Migration 0013 adds the headcount CHECK to `declarations`; it would fail on a database that already holds
  hospitality declarations made without one. None does: ticket 06 has reached no shared database (local only).
- A submission refused for the date or a missing procedure still counts against the hourly caps (review finding
  5): the caps are high (20 declarations, 30 uploads) and counting first keeps the check outside the transaction.
- "Within the limit" includes equal to it: only an amount above the limit needs approval (the screens' wording).
- The approver for the line-manager step is the manager **when it was made**. If an admin changes someone's line
  manager later (not a deactivation), pending approvals stay with the earlier manager.
- Top management reads a declaration only when it is routed to them (the roles grid says "summary"; approving needs
  the detail).
- `status` isn't frozen by the trigger: ticket 07 sets it. Today a noted declaration can't become anything else
  (the steps check), and nothing in the app updates it.

## Carried forward to later tickets
- **Ticket 07 (decide):** approve/reject per step with a conditional update (decide once); freeze status
  transitions in the database; no self-approval at the compliance and top-management steps (another officer or
  top manager); if the declarant is the only holder of a step's role, decide who acts. "My declarations", the
  detail pages and the register; show the receipt there. The email links point at `/declarations/:id`, which
  doesn't exist yet: until ticket 07 an approver following the email gets a 404 (review finding 7).
- **Ticket 07 (review findings 1, 3 and 6):** the line-manager step is decided by the person in `line_manager_id`
  whatever roles they hold (a manager need not have the `line_manager` role; `canReadDeclaration` already lets
  them read it). Tests: a declarant who is the only holder of a step's role; a manager without the
  `line_manager` role deciding. Migration 0012's `abms_freeze_declaration` lets a route move only on a
  deactivation: ticket 07 replaces it to allow the decide transitions too.
- **Ticket 07:** when a pending approval moves (deactivation), email the new approver.
- **Ticket 12 (home pages):** "Awaiting your approval" from `approval_steps` and `line_manager_id`.
- **Deploy:** the receipts bucket, as for policy PDFs (ticket 05).

## Review (different-model review, ARCHITECTURE §10)
Sonnet reviewer (`ticket-reviewer` instructions).

**Round 1** (`65eb144`): CHANGES NEEDED. 0 blocker, 2 should-fix, 1 carry-forward, 5 nits.

| # | Finding | Severity | Outcome |
|---|---|---|---|
| 1 | A manager without the `line_manager` role (e.g. Lim Wei Ming) couldn't read the declaration or receipt routed to them | should-fix | **Fixed.** Whoever `line_manager_id` names can read it, whatever their roles; team view still needs the role. Tested. |
| 2 | Deactivating a manager failed (whole transaction rolled back) when the next manager up was the declarant of a pending one | should-fix | **Fixed.** That declaration goes to compliance instead; the rest move up. Tested with the reviewer's scenario. |
| 3 | Self-approval when the declarant holds the approving role; manager without the role deciding | carry-forward | **Carried forward to ticket 07**, with the tests to add. |
| 4 | `parseRinggit` accepted misplaced commas (`12,50` → RM 1,250) | nit | **Fixed.** Commas only as thousands separators. Tested. |
| 5 | No rate limit on declarations without a receipt | nit | **Fixed.** 20 per person per hour. Tested. Rejected submissions still count: **answered** (Notes). |
| 6 | The routing grant let the app rewrite any pending route | nit | **Fixed.** Migration 0012: a route moves only as a deactivation moves it, for the owner too. Tested. Ticket 07 replaces the function. |
| 7 | Email link points at a page that doesn't exist until ticket 07 | nit | **Carried forward to ticket 07** (noted there). |
| 8 | Hospitality limit is per person, but the form has no headcount | nit | **Fixed** after the user decided: number of people and who attended, checked per person (Decisions). Tested. |

**Round 2** (`014453d`): **PASS WITH NOTES.** All eight confirmed; one new nit.

| # | Finding | Severity | Outcome |
|---|---|---|---|
| 9 | `parseRinggit` accepted a leading zero before a comma group (`0,500` → RM 500) | nit | **Fixed** after round 2 (first group must start 1–9). Tested; not re-reviewed, as the verdict was already a pass. |

**Round 3** (headcount, added after the user's decision): see below.
