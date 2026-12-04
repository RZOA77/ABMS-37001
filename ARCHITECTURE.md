# ABMS — Architecture

> Draft v0.1, 3 Dec 2026. Built from `BRIEF.md` v0.1 and the ABMS build playbook. Items marked **TBC** follow the brief's open questions; confirm them before the first ticket. Next step: a second-model review of the schema and roles grid.

## 1. Stack (book default, **TBC**)
| Part | Choice | Why |
|---|---|---|
| App | TanStack Start, TypeScript | One codebase for pages and server functions; the browser only talks to our server. |
| Validation | Zod on every server input | Rule: all input validated on the server. |
| Database | Neon Postgres + Drizzle ORM | Constraints do the heavy lifting for the never-break rules. Migrations via `npm run db:generate`, never `drizzle-kit push`. |
| Auth | A maintained library (Better Auth proposed, **TBC**) | Never hand-rolled. Email + password with optional Microsoft/Google sign-in for staff. |
| Files | S3-compatible object storage with signed URLs (**TBC**: Cloudflare R2 or AWS S3 ap-southeast-1) | Evidence attachments and exported PDFs. DB holds the key only. |
| PDF | Server-side PDF library (**TBC**) | Evidence pack is built from records only (brief rule 6). |
| Email | Transactional email provider (**TBC**) | Approval requests, case assignments. Never contains whistleblower identity or case detail. |
| Hosting | Vercel (Pro once the pilot is a paying customer) | |
| Region | Vercel `sin1` + Neon AWS `ap-southeast-1` (Singapore), **TBC** | Server and DB in the same region, nearest to Malaysia. |
| Repo / CI | GitHub, branch per ticket, preview deploy per PR | |

## 2. System map
```mermaid
flowchart LR
  subgraph Users
    S[Staff / managers / compliance / investigators / management]
    A[Anonymous reporter<br/>no account]
  end
  S -->|HTTPS, session cookie| APP
  A -->|HTTPS, no cookie| APP
  subgraph Vercel sin1
    APP[TanStack Start app<br/>pages + server functions]
  end
  APP -->|Drizzle, server only| DB[(Neon Postgres<br/>ap-southeast-1)]
  APP -->|put / signed GET| OBJ[(Object storage<br/>private bucket)]
  APP -->|send| MAIL[Email provider]
  APP -->|errors, no personal data| LOG[Logs / error tracker]
  BK[Nightly pg_dump] -->|read-only role| DB
  BK --> OFF[(Backup store<br/>agents can't reach)]
```
Rules: the browser never talks to the DB, storage or email directly. Downloads use short-lived signed links issued after an access check. No AI at run time in v1.

## 3. Database: the six questions
1. **Things:** users, risks, controls, declarations, third parties, due-diligence checks, cases, policies and their versions, acknowledgements, evidence exports, attachments.
2. **Facts:** who owns a risk and its rating; what was given or received, by whom, worth how much, and who decided; what checks were done on a third party; what a case says and where it stands; who acknowledged which policy version and when.
3. **Relationships:** a user has one line manager; a risk has many controls; a third party has many due-diligence checks; a case has one assigned investigator and many notes; a policy has many versions; a version has many acknowledgements.
4. **Never happens → constraints:** see §5 (self-approval, duplicate acknowledgement, hard delete, float money, duplicate reference codes).
5. **Changes over time → snapshots:** a declaration stores the limit and policy version in force when it was made; an acknowledgement points at a specific policy version; an evidence export stores its period, its row counts and a SHA-256 of the PDF; every change writes an audit event with before and after.
6. **Who sees each row:** see the roles grid (§6).

## 4. Tables (v1)
Single organisation in v1 (multi-tenant is Out). All ids are UUIDs; all timestamps `timestamptz`; money is `bigint` sen.

| Table | Key columns | Notes |
|---|---|---|
| `users` | email (unique), name, manager_id → users, active | Deactivate, never delete. |
| `user_roles` | user_id, role | Roles: `staff`, `line_manager`, `compliance_officer`, `investigator`, `top_management`, `admin`. Unique (user_id, role). |
| `risks` | title, description, owner_id, likelihood, impact, rating, status, next_review_on | |
| `controls` | risk_id, description, owner_id, effectiveness | |
| `declarations` | type (gift/hospitality/donation), direction (given/received), counterparty, value_sen, occurred_on, declarant_id, status (pending/approved/rejected/noted), approver_id, decided_at, decision_note, limit_sen_at_time, policy_version_id | Below limit → `noted`, no approval needed. |
| `third_parties` | name, registration_no, type (supplier/agent/JV/other), country, risk_rating, status (pending/approved/rejected) | |
| `due_diligence_checks` | third_party_id, checks_done (jsonb list), findings, risk_rating, performed_by, approved_by, approved_at | |
| `cases` | reference_code (unique), access_hash, channel (anonymous/named), category, description, status, assigned_investigator_id, outcome, outcome_approved_by | `access_hash` = hash of the reporter's passphrase, via the auth library's hasher. |
| `case_reporter_identity` | case_id (unique), name_enc, contact_enc | Separate table, app-level encrypted (key in server env). Only read by the assigned investigator's code path. |
| `case_notes` | case_id, author_id, body, visible_to_reporter | |
| `policies` / `policy_versions` | title; version_no, file_key, effective_from | Unique (policy_id, version_no). |
| `acknowledgements` | user_id, policy_version_id, acknowledged_at | Unique (user_id, policy_version_id). |
| `attachments` | entity_type, entity_id, file_key, uploaded_by, sha256 | |
| `evidence_exports` | period_start, period_end, generated_by, file_key, sha256, row_counts (jsonb) | Immutable once written. |
| `audit_events` | actor_id (nullable for anonymous), entity_type, entity_id, action, before (jsonb), after (jsonb), at | Insert-only. Written in the same transaction as the change. |
| `rate_limits` | key, window_start, count | Sign-in, reset, anonymous report, case status check, uploads. |
| `auth_two_factors` | user_id (unique), secret (encrypted), backup_codes (encrypted), verified, last_used_step, pending_secret | Ticket 05: authenticator app, required for everyone. Never deleted; an admin reset clears it. |
| `auth_accounts`, `auth_sessions`, `auth_verifications` | user_id → users; password hash; session token, expires_at; hashed reset token | Better Auth's tables (ticket 03), keyed by `users.id`. Sessions and used reset tokens are deleted: the only `DELETE` grants `abms_app` has. No IP or user agent stored. |

## 5. How the never-break rules are enforced
| Brief rule | Enforcement (code + DB) |
|---|---|
| 1. Whistleblower identity only to assigned investigator | Identity in its own encrypted table; one server function reads it and checks `assigned_investigator_id = current user`. Not joined in any list query, export or email. Anonymous submissions store no IP or user agent. |
| 2. Nobody approves their own work | `CHECK (approver_id <> declarant_id)` on declarations; `CHECK (approved_by <> performed_by)` on due diligence; `CHECK (outcome_approved_by <> assigned_investigator_id)` on cases. Server checks too, with a clear message. |
| 3. No hard deletes, full trail | App DB role has no `DELETE` grant on any record table (only on `auth_sessions` and `auth_verifications`, which hold live secrets, not records; sign-in, sign-out and resets are audited instead) and no `UPDATE`/`DELETE` on `audit_events` and `evidence_exports`. Every write goes through one helper that also inserts the audit event. |
| 4. Role + ownership on every row | Every server function starts with `requireUser()` + an access rule from §6. Not allowed → 404. Responses select only needed columns. |
| 5. Money in integer sen | `bigint` columns; Zod parses ringgit input to sen on the server; display formatting only at the edge. |
| 6. Evidence pack is records only | Pack built by a deterministic server function from queries; no AI call exists in the codebase in v1. Counts and hash stored in `evidence_exports`. |

Race conditions: approve/reject is a single conditional update (`… WHERE id = $1 AND status = 'pending'`), so a declaration can only be decided once.

## 6. Roles grid
R = read, C = create, U = update, A = approve/decide. "Own" = rows they created or own; "team" = rows of users whose manager_id is them.

| Resource | Staff | Line manager | Compliance officer | Investigator | Top management | Admin |
|---|---|---|---|---|---|---|
| Risks & controls | R (own as owner) | R (own) | R C U all | – | R all | – |
| Declarations | R C own | R own; R A team | R all; A where no manager | – | R summary | – |
| Third parties & DD | – | – | R C U A all (not own checks) | – | R summary | – |
| Cases (content) | – | – | R list + assign; A outcome (not own) | R U assigned only | Counts only | – |
| Reporter identity | – | – | – | R assigned only | – | – |
| Policies & versions | R; ack own | R; ack own | R C U | R; ack own | R; ack own | – |
| Acknowledgement status | own | team | all | own | summary | – |
| Evidence export | – | – | C R | – | R | – |
| Users & roles | own profile | own profile | R | – | – | R C U (deactivate) |
| Audit events | – | – | R (excl. case content) | R for assigned cases | – | R |
| Anonymous reporter (no account) | Submit case; check status + reporter-visible notes with reference code + passphrase. | | | | | |

Admin manages accounts only and cannot read cases, declarations or identity. Nobody holds both `compliance_officer` and `investigator` on the same case.

## 7. Key flows
- **Declare a gift:** staff submits → server validates (Zod), converts to sen, snapshots current limit and policy version → if above limit, status `pending` and the line manager is emailed (no detail in the email, just a link) → manager approves via conditional update → audit event.
- **Anonymous concern:** signed-out form → rate-limited by DB counter → server creates case, generates reference code and passphrase (shown once, never emailed) → stores only a hash of the passphrase → compliance officer assigns an investigator.
- **Evidence pack:** compliance officer picks a period → server queries each register for the period → builds the PDF mapped to ISO 37001 clauses and TRUST principles → uploads to storage → records hash and counts → returns a short-lived signed link.

## 8. Security checklist (from the playbook; evidence per item needed at review)
1. Every route has an explicit access rule; protected routes check sign-in, role, ownership.
2. All input validated with Zod; values and limits come from the DB.
3. No `sql.raw` with user input.
4. Rate limits counted in the DB (sign-in, reset, anonymous report, status check, uploads).
5. Cookies `HttpOnly`, `Secure`, `SameSite=Lax`; Origin check on mutations; no change on GET.
6. No secret in `VITE_`, the repo or screenshots. Encryption key for reporter identity is a server env var.
7. Responses select only needed fields.
8. Generic errors with a reference code to the user; detail in logs, with no personal data or case content.
9. Sign-in and reset messages don't reveal whether an account exists.
10. Production source maps off.
11. Only server code touches the DB.

## 9. Operations
- **Environments:** local (Neon dev branch) → preview per PR (Neon branch) → production. Agents get dev credentials only.
- **Migrations:** generate → review the SQL → rehearse on a Neon branch of prod → backup export → apply at a quiet hour. Additive changes preferred.
- **Backups:** Neon point-in-time restore plus a nightly `pg_dump` to storage agents can't reach. Practise one restore before go-live.
- **Logs:** request id, route, user id, error. Never case content, reporter identity or declaration notes.
- **PDPA:** a data map listing where each personal field lives, who can see it, and how one person's data is exported or anonymised on request (anonymise, because hard delete is not allowed).

## 10. Definition of done (every ticket)
- [ ] Does what the ticket says; seen working in the browser
- [ ] Automated tests: main path + at least one failure path (including a cross-role 404 where data is private)
- [ ] Inputs validated on the server; private data has an ownership check
- [ ] Every write produces an audit event
- [ ] Errors: helpful message + reference code to user; detail to logs
- [ ] No secrets in code or browser
- [ ] Different-model review done (`ticket-reviewer` agent on Sonnet, loop in `CLAUDE.md`); verdict PASS; every finding fixed, carried forward or answered in the ticket notes
- [ ] Committed with a clear message (imperative subject ~50 chars; body = why)

## 11. Build order (app works after every step)
1. Skeleton: app, DB connection, auth, roles, audit helper, error handling, deploy to preview.
2. Policies, versions and acknowledgements.
3. Gifts, hospitality and donations register with approvals.
4. Risk register and controls.
5. Third parties and due diligence.
6. Whistleblowing intake, assignment, investigator view, anonymous status check.
7. Management dashboard.
8. Evidence pack export.

## 12. Open decisions
- Confirm stack, auth library, object storage, PDF and email providers.
- Confirm region (Singapore assumed).
- Gift / hospitality limits and approval tiers, including who approves when the declarant has no manager.
- Who approves a case outcome: compliance officer (assumed) or a separate committee.
- Bahasa Malaysia in v1 (affects UI copy and the evidence pack).
