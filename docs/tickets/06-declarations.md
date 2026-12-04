# Ticket 06 · Submit a declaration with limit rules

**Status:** built on branch `feature/06-declarations` (based on `feature/05-policies`). Review: see below.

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
- **Hospitality is checked on the total, not per person** (review finding 8): the limit is "per person per
  occasion", but the form has no headcount, so a RM 1,000 dinner for 5 goes for approval. This errs on the safe
  side; **question for the user** whether to add a headcount field.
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
