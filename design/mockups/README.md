# ABMS screen mockups

Source files for the 41 screen mockups, exported from the Claude design canvas
"ABMS screen mockups" (https://claude.ai/artifact/8m3TXtX1UbePF9MTAU45Bc).
The canvas is the place to view and edit them; this folder is the versioned copy.

- `canvas.json` — layout of the canvas (which screen sits where, row titles).
- `Sidebar.dc.html` — the shared, role-aware menu every signed-in screen uses.
- `*.dc.html` — one file per screen, listed below.

| # | File | Screen | Seen as |
|---|---|---|---|
| 01 | SignIn | Sign in | Everyone |
| 02 | ResetPassword | Forgot / reset password | Everyone |
| 03 | SpeakUp | Speak-up form (anonymous) | Anyone, no account |
| 04 | ReportSubmitted | Report submitted: code and passphrase | Anyone |
| 05 | CheckReport | Check my report | Anyone |
| 06 | Main | Home / my tasks | Line manager |
| 07 | Policies | Policies | Staff |
| 08 | PolicyRead | Read and acknowledge a policy | Staff |
| 09 | MyDeclarations | My declarations | Staff |
| 10 | NewDeclaration | New declaration | Staff |
| 11 | DeclarationDetail | Declaration detail and approval | Line manager |
| 12 | DeclarationRegister | Declarations register | Compliance officer |
| 13 | RiskRegister | Risk register | Compliance officer |
| 14 | RiskDetail | Risk detail and controls | Compliance officer |
| 15 | ThirdParties | Third parties | Compliance officer |
| 16 | ThirdPartyDetail | Third-party detail | Compliance officer |
| 17 | DueDiligenceForm | Due-diligence check | Compliance officer |
| 18 | CaseList | Cases | Compliance officer |
| 19 | CaseDetail | Case detail | Investigator |
| 20 | Dashboard | Management dashboard | Top management |
| 21 | EvidencePack | Evidence pack | Compliance officer |
| 22 | PolicyManagement | Policy management | Compliance officer |
| 23 | Users | Users | Administrator |
| 24 | UserDetail | User detail | Administrator |
| 25 | HomeStaff | Home | Staff |
| 26 | HomeCompliance | Home: compliance to-do list | Compliance officer |
| 27 | HomeInvestigator | Home: my cases | Investigator |
| 28 | HomeAdmin | Home: accounts | Administrator |
| 29 | TeamDeclarations | Team declarations (direct reports only) | Line manager |
| 30 | MyDeclarationDetail | My declaration (read-only, follow-up note) | Staff |
| 31 | ComplianceReview | Compliance review of a public-official declaration | Compliance officer |
| 32 | NewRisk | New risk (live likelihood × impact rating) | Compliance officer |
| 33 | NewThirdParty | New third party (red-flag questions, duplicate check) | Compliance officer |
| 34 | OutcomeApproval | Approve case outcome (summary only, no reporter words or identity) | Compliance officer |
| 35 | GiftLimits | Gift limits and approval rules | Compliance officer |
| 36 | InviteUser | Invite user | Administrator |
| 37 | CsvImport | CSV import with row-by-row checks | Administrator, compliance officer |
| 38 | AcceptInvite | Accept invite: set password and two-step sign-in | New user |
| 39 | MyProfile | My profile | Everyone signed in |
| 40 | AuditLog | Audit log | Compliance officer, administrator |
| 41 | ErrorStates | Not found, error with reference, too many tries, signed out, empty state | Everyone |

Top management has no separate Home: their sidebar opens on the Management dashboard.

All names, companies and figures in the mockups are invented sample data.
The files use the design canvas's own format, so they open properly only in the canvas.
The working app built from them is in `src/` on the `feature/clickable-screens` branch.
