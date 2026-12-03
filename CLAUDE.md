# ABMS: working rules

Anti-bribery management system (ISO 37001 / MACC Act s17A). Read `BRIEF.md` and `ARCHITECTURE.md` before changing code. Ticket notes live in `docs/tickets/NN-name.md`.

## Every ticket ends with a Sonnet review (required)

A ticket is not done, and is not reported as done, until the review loop below has passed. This is the "different-model review" in ARCHITECTURE.md §10.

1. **Build.** Finish the ticket on its own branch (`feature/NN-short-name`). `npm test`, `npm run build`, `npx tsc --noEmit` and `npm run db:check` all pass. Commit.
2. **Review.** Run the `ticket-reviewer` agent (`.claude/agents/ticket-reviewer.md`, always on Sonnet). Give it the ticket number and title, the ticket's "done when" list, the commit range, and a local `TEST_DATABASE_URL`. Never give it remote database credentials.
3. **Fix.**
   - Fix every `blocker` and `should-fix` in this ticket, each with a test where one is possible.
   - Move each `carry-forward` into the named later ticket's notes.
   - Fix or answer each `nit`.
   - Don't argue a finding away. If you disagree, write down why in the ticket notes, and the user sees it.
4. **Re-review.** Commit the fixes and send them to the **same** reviewer (SendMessage to it, so it keeps its context) to confirm each fix and look for new problems. Repeat until the verdict is `PASS` or `PASS WITH NOTES`.
5. **Escalate after 3 rounds.** If the verdict is still `CHANGES NEEDED` after 3 review rounds, stop and ask the user, listing what is still open.
6. **Record.** In `docs/tickets/NN-name.md`, add a **Review** table: each finding, its severity, and its outcome (fixed / carried forward to ticket NN / answered, with the reason). Include the number of rounds and the final verdict.
7. **Report.** Only now tell the user the ticket is done, and include the review summary: rounds, findings by severity, and anything carried forward. Then open a pull request if they asked for one.

The reviewer reads and runs tests only. It never edits files, pushes, or calls Neon, Vercel or GitHub.

## Other standing rules
- Never run anything against the Neon `production` branch. Use the `dev` branch or a local Postgres. The seed only runs on databases whose comment says `abms.environment=development` or `preview`.
- Migrations: `npm run db:generate`, then read the SQL, then commit it. Never `drizzle-kit push`. Don't rewrite a migration once it has reached any shared database.
- Commit messages: imperative subject of about 50 characters; the body says why.
