# EnternS LeadHub — deadline submission snapshot

Date: 27 December 2026  
Target branch: `main`

## Changes made for the deadline
- Added an **AI Assistant** navigation entry for Admin, Salesperson and Artist.
- Added a role-scoped AI Assistant placeholder that clearly states the provider connection is scheduled for tomorrow. No fake chat responses or unprotected AI data access are enabled.
- Added a clear leaderboard workspace placeholder describing the performance metrics that still need verified data workflows.
- Added a fallback for lead duplicate checks: if the optional `find_duplicate_leads` RPC is missing, the app performs RLS-scoped exact-match checks on company name, website and contact email. If those checks fail, saving stops.
- Corrected dashboard wording so total project contract value is not presented as received revenue and estimated commission share is not presented as realized profit.
- Clarified the settings placeholder so unverified company-wide controls cannot be changed from the UI.

## Existing workflows with implementation present
These areas have code in the repository, but still require role-by-role acceptance against the connected database:
- Sign-in, first-login password change and role-based navigation.
- Employee management UI/API (create, reset password, freeze/reactivate and soft delete).
- Lead creation, detail editing, communication notes, follow-ups, assignment and conversion UI.
- Project assignment and delivery progress/status updates.
- Notification, profile, team and audit read views.
- Outreach templates and reports/CSV export.
- Finance pages remain deliberately read-only.

## Not complete or not accepted
- AI provider connection, AI chat history and permission-scoped retrieval.
- Full commission versioning, approval freeze, receipt reconciliation, payout and audited adjustment workflows.
- Client ratings/reviews, verified leaderboard calculations, file permissions and project chat.
- Full 12-status lead workflow, drafts, all alert rules and full acceptance of reassignment history.
- Settings persistence and full report filters.
- End-to-end tests for every role and every workflow.

## Release and data-safety gates
- The live Supabase schema previously inspected does not yet contain the Owner setup objects or duplicate-check RPC expected by some app code. The lead duplicate fallback reduces one blocker; Owner setup remains blocked until the correct migrations are applied.
- Do not apply the repository migrations to the connected Supabase project until it is explicitly confirmed to be isolated staging and its schema/backups are reviewed.
- Finance mutations and privileged RPC permissions require a security review before production use.
- A successful production build, browser acceptance run, staging restore test and production deployment have **not** been verified in this deadline pass.

## Submission wording
This is a deadline-ready implementation snapshot with the existing core workspace and additional UI/fallback work committed to `main`. It is **not** a claim that 90% of all production workflows are fully tested or that financial workflows are production-ready.
