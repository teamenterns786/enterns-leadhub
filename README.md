# EnternS LeadHub

Next.js App Router + TypeScript workspace for EnternS, styled from the supplied staging HTML and brand guide.

## Connected services
- Supabase Auth uses Employee ID for employees and email address for the Owner.
- PostgreSQL reads use the signed-in user's Supabase session and existing RLS policies.
- The Supabase URL and publishable key are public client settings. Service-role and setup credentials stay server-side and must never use a `NEXT_PUBLIC_` variable.

## One-time Owner setup
1. Review the current production schema, then apply `supabase/migrations/202612250001_owner_profiles.sql`, `supabase/migrations/202612250002_employee_source.sql`, and `supabase/migrations/202612250003_employee_management_state.sql` to the connected Supabase project.
2. Enable email confirmation in Supabase Auth and configure the production URL as an allowed redirect URL.
3. Set `OWNER_SETUP_ACCESS_SECRET` (at least 32 random characters), `FIRST_OWNER_SETUP_EMAIL`, and the existing Supabase server credentials in the deployment environment. Keep all setup secrets server-side.
4. Visit `/setup-admin`. The browser's native Basic Auth prompt uses username `owner-setup` and the configured access secret; there is no setup-token field in the form.
5. Submit the allowlisted email and password. The Owner remains pending until the Supabase verification link is used. The database enforces a single permanent Owner profile, and the Owner has no employee ID.

The setup route is intentionally unavailable until both setup environment variables are configured. Setup also fails closed if any existing `profiles` row has role `admin`; it will not create a second Admin alongside a legacy account. Owner registration uses one database RPC so the singleton `owner_profiles` row and its compatibility `profiles` row are created atomically. Database triggers prevent another Admin profile, prevent the Owner from gaining an Employee ID or being demoted, and protect the verified Owner identity from deletion/reassignment. The app and employee-management APIs authorize Admin actions only when the signed-in identity matches an active Owner record. Existing Admin profiles are not migrated or altered; they must be removed by the authorized owner of the production database before initial Owner setup.

`profiles.status` remains the authentication state (`active`/`inactive`). `profiles.employee_management_state` carries the employee lifecycle (`active`/`inactive`/`frozen`/`deleted`) so freeze/delete operations do not violate the existing status constraint. Existing inactive profiles are backfilled as `inactive`; no account or history rows are deleted. The Source migration is idempotent and leaves the already-present nullable `profiles.source` column/data unchanged.

Employee lifecycle transitions are:
- Create: `profiles.status=active`, `employee_management_state=active`, Auth account not banned.
- Freeze: `profiles.status=inactive`, `employee_management_state=frozen`, Auth account banned.
- Reactivate/unfreeze: `profiles.status=active`, `employee_management_state=active`, Auth ban removed.
- Soft delete: `profiles.status=inactive`, `employee_management_state=deleted`, Auth account banned; profile and business history remain and the directory hides the record.
- Deleted accounts cannot be reactivated or reset through the employee APIs.

**Schema review required before merging/applying:** the user confirmed `profiles.source` is nullable text, `employee_id` is NOT NULL UNIQUE, `id` is a UUID primary key referencing `auth.users(id) ON DELETE RESTRICT`, `role` allows `admin`, `salesperson`, `artist`, and `hr`, `status` allows only `active` and `inactive`, there are two Admin profiles, and `owner_profiles` does not yet exist. These findings support the nullable Employee ID migration and show why the separate employee lifecycle column is required. Existing triggers, functions, policies, grants, other constraints and exact column definitions are still unknown. Confirm them before applying the migrations. The migrations have not been run or validated against the live PostgreSQL database.

## Implemented in this iteration
- Responsive branded shell, role-based navigation, login/logout, profile lookup.
- Protected one-time Owner setup with a singleton Owner profile, email verification, and email-based sign-in.
- Employee source capture/display, normalized employee IDs, and corrected password-reset authorization parsing.
- Live dashboard counts and scoped lead/project/follow-up reads.
- Lead creation using the existing `public.leads` schema.
- Follow-up completion, employees/teams/notifications/audit/profile read views.
- Finance pages are deliberately read/write limited until protected RPCs and ledger views are verified.
- AI Assistant navigation and a role-scoped placeholder are present for Admin, Salesperson and Artist; provider/data integration is intentionally deferred.
- Lead duplicate detection falls back to RLS-scoped exact-match checks when the optional `find_duplicate_leads` RPC is absent; it still stops if the fallback queries fail.

## Remaining work
The provided guide describes additional workflows including lead activity history, duplicate checking, reassignment, deal conversion, artist assignment/progress, commission versioning and approval, client receipts, payouts, team membership, file permissions, project chat, ratings, leaderboards, reports, templates, and settings. These must be implemented against verified database functions and RLS policies before enabling financial or privileged mutations. AI assistant is later scope per the guide.
