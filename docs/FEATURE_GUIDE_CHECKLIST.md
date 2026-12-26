# Feature guide acceptance checklist

Baseline: `feature/owner-admin-setup`. Source: December 2026 Complete feature guide and project history, sections 3–10. Statuses below distinguish existing code from verified behavior. No staging or production migrations have been run as part of this work.

## Status key
- Existing / unverified: code or a prior implementation is present; not accepted until UI, API and database behavior are tested together.
- Pending: implementation and/or integration remains.
- Blocked: requires environment access or an explicit decision.

## Acceptance order

| Area | Status | Acceptance checks |
| --- | --- | --- |
| Owner setup | Existing / unverified | First-time setup, single permanent Owner, email confirmation, no Employee ID, repeat setup rejected. |
| Employee management | Existing / unverified | Create, source, first-login password change, reset, freeze, reactivate, soft delete with history retained. |
| Leads | Partial / unverified | Full fields, drafts, duplicate warnings, 12 statuses, pricing, immutable activity, follow-ups, search/filter/sort, assignment and once-only alerts, creator read-only after reassignment. |
| Conversion | Existing / unverified | Existing `202612220001_convert_lead_to_project.sql` and UI: client/project creation, lead converted, notifications, no duplicate conversion; verify reported advance is not actual payment. |
| Projects | Partial / unverified | Assignment, deadline, requirements, progress, status, timeline, approval and notifications. |
| Finance | Pending | Per-project 50/20/30 default split, version history and reason, approval freeze, actual receipts, payable calculation, payouts, overrides, voids, adjustments, private views. |
| Notifications | Partial / unverified | Unread count, read/dismiss, exact record links, all guide events and recipient-only finance. |
| Profiles | Pending | Private and professional fields, first-login setup, HR approval, levels per 10 approved projects, badges and progress. |
| Teams | Partial / unverified | Admin create, many-to-many membership, completed projects, average rating. |
| Client ratings | Pending | Unique public link after approval, 1–5 stars and review, one submission, aggregate project/person/team ratings. |
| Leaderboards | Pending | Sales, artists, teams; nine categories and five time filters, no money, HR excluded, weekly Admin notification, staff switch. |
| Files | Pending | Lead/project categories, reference access for assigned artist, invoices Admin-only. |
| Project chat | Pending | Assigned artist and salesperson text chat, Admin read, timestamps and notifications. |
| AI assistant | Pending | Answers based on platform data only, caller permissions, no invented figures, company finance Admin only. |
| Templates | Partial / unverified | All outreach types, editable placeholders, copy only, no automatic sending. |
| Reports | Partial / unverified | Leads by service/source/status/country, conversion rates, CSV export. |
| Settings | Partial / unverified | Monthly target, default commission, leaderboard switch, account management. |
| Audit | Partial / unverified | Admin read, sensitive actions recorded with actor and timestamp. |

## Environment and release gates
- [ ] Identify and confirm an isolated staging Supabase project; no production credentials.
- [ ] Inventory actual staging schema, migration history and existing records before applying migrations.
- [ ] Resolve existing legacy Admin profiles through an approved preservation/migration plan; do not delete accounts.
- [ ] Run migrations only on isolated staging and record results.
- [ ] Run lint, typecheck, build and automated tests; run role-by-role end-to-end workflow and finance checks.
- [ ] Verify data preservation and restore from a staging backup.
- [ ] Obtain separate approval before production migration, deployment or merge to main.

## Baseline notes
README documents that existing Admin rows and exact live schema need reconciliation before first Owner setup. The source and employee lifecycle migrations are `202612250002_employee_source.sql` and `202612250003_employee_management_state.sql`; Owner setup is `202612250001_owner_profiles.sql`. The conversion migration is `202612220001_convert_lead_to_project.sql`. These are present in the repository; presence does not establish application to a database.

The guide's pages 9–11 distinguish simulated previews from the secure staging app and state that the original 218 tests had not run against a real Supabase project. Do not treat those tests as passing in this repository without execution evidence.
