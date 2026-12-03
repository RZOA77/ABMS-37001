# ABMS — Brief

> Draft v0.1, 3 Dec 2026. Lines marked **TBC** are assumptions to confirm before any code. Next step: a sceptical second-model review of this file.

## Purpose
ABMS is a web app that helps a Malaysian commercial organisation run its anti-bribery management system in line with ISO 37001. It also builds the evidence the organisation would need to show "adequate procedures" (the TRUST principles) under Section 17A of the MACC Act 2009, in force since 1 June 2020.

- **Named real user:** **TBC**. Assumed to be the compliance / integrity officer of one pilot organisation.
- **Success sign (checkable):** the pilot organisation's compliance officer can produce a complete adequate-procedures evidence pack for one quarter from ABMS in under 30 minutes. That covers risk register, gifts register, due-diligence records, training records and whistleblowing case log, and today the same job is done by hand. **TBC**

**Why now:** Malaysia's TI Corruption Perceptions Index went 51 → 47 → 52 (2020 → 2022 → 2025). The priorities called out for stronger integrity include transparent procurement, whistleblower protection and accountability, and ABMS supports all three inside an organisation.

## Scope
**In (v1)**
- Bribery risk register: risks, owners, ratings, controls, review dates.
- Gifts, hospitality and donations register: declare, approve or reject, with limits.
- Third-party due diligence: supplier and agent records, risk rating, checks done, approval.
- Whistleblowing and concerns intake, with confidential case handling.
- Training and policy acknowledgements: who has read and acknowledged which policy version.
- Evidence pack export (PDF) per period, mapped to ISO 37001 clauses and the TRUST principles.

**Out (with reason → revisit trigger)**
- Payments or paid subscriptions: the pilot is free, so there's no money path yet → revisit when the second organisation signs up.
- Multi-organisation SaaS (tenants): one pilot organisation first → revisit after the pilot proves the success sign.
- AI scoring of risks or due diligence: anything permission- or judgement-related stays human ("AI proposes, code checks, human decides") → revisit only with a written check for its output.
- External certification-body workflow (audit scheduling, NCR tracking): not needed to prove value → revisit when the pilot organisation books an ISO 37001 audit.
- Mobile app: responsive web is enough → revisit if more than 50% of usage is on phones.
- Integrations (HR, ERP, procurement systems): manual import (CSV) for v1 → revisit when the import is used weekly.

## User stories
1. As a **compliance officer**, I record a bribery risk with an owner, rating and controls, so the register is current.
2. As a **staff member**, I declare a gift or hospitality item I gave or received, so it is on record before I accept or give it.
3. As a **line manager**, I approve or reject my team's declarations above the limit, so decisions are made and logged by the right person.
4. As a **compliance officer**, I record due diligence on a third party before it is approved, so risky partners are caught early.
5. As **anyone, including an outsider**, I raise a concern anonymously and can check its status with a reference code, so I can speak up safely.
6. As an **investigator**, I see only the cases assigned to me, so whistleblower identity and case detail stay confidential.
7. As a **staff member**, I read and acknowledge the current anti-bribery policy, so the organisation can show who was trained.
8. As **top management**, I see a one-page dashboard of open risks, overdue reviews and open cases, so I can meet my oversight duty.
9. As a **compliance officer**, I export the evidence pack for a period, so I can hand it to auditors or regulators.

## Data, money and personal data
- **Data:** risks, controls, declarations, third parties, due-diligence checks, cases, policies, acknowledgements, an audit trail of every change.
- **Money:** gift and hospitality values only, stored as integer sen (MYR minor units). No payments in v1.
- **Personal data (PDPA 2010 applies):** staff names, emails, roles; third-party contact details; whistleblower identity (optional, highly sensitive); case content. Region: **TBC**, assumed Singapore, the nearest available region to Malaysia.

## Rules that must never break
1. A whistleblower's identity is never visible to anyone except the assigned investigator, and only if the whistleblower gave it.
2. Nobody approves their own declaration, due diligence or case outcome.
3. Records are never hard-deleted. Changes are append-only with who, when and what changed.
4. Every user sees only the records their role and ownership allow. Other people's records return 404.
5. Monetary values are integer sen, never floating point.
6. The evidence pack shows only what the records say. Nothing is generated or filled in by AI.

## Done means (checkable in a browser in under 5 minutes)
- Sign in as staff → declare a gift → sign in as manager → approve it → it shows in the register with the approver and time.
- Raise an anonymous concern while signed out → get a reference code → check status with the code. Sign in as a non-assigned investigator → the case is not visible.
- Export last quarter's evidence pack → the PDF lists every risk, declaration, due-diligence record, case count and policy acknowledgement for that period.

## Open questions
- Who is the named pilot user and organisation?
- Stack and hosting region: book default (TanStack Start, Neon, Vercel) or other?
- Gift and hospitality limits and approval tiers (from the pilot's own policy).
- Does the pilot need Bahasa Malaysia in v1?
