# ABMS

Anti-bribery management system (ISO 37001 / MACC Act s17A). See `BRIEF.md` and `ARCHITECTURE.md`.

## Current state: clickable prototype

All 41 screens from the design mockups are built in TanStack Start with **sample data only**:
no database, no sign-in, nothing is saved. Each screen shows the menu for one fixed role.
The tour page at `/` lists every screen with the role it is for.

The static mockups under `public/mockups/` are generated from the design canvas
(`design/mockups/*.dc.html` on the design branch):

```bash
python3 scripts/export_mockups.py <path-to>/design/mockups public/mockups
```
Real features are wired in ticket by ticket, following the build order in `ARCHITECTURE.md`.

## Run locally

```bash
npm install
npm run dev   # http://localhost:3000
```

## Deploy

Vercel builds every branch as a preview. Merging to `main` deploys to production.
