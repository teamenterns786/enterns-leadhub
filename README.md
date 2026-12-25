# EnternS LeadHub

Next.js App Router + TypeScript workspace for EnternS, styled from the supplied staging HTML and brand guide.

## Connected services
- Supabase Auth uses Employee ID for employees and email address for the Owner.
- PostgreSQL reads use the signed-in user's Supabase session and existing RLS policies.
- The Supabase URL and publishable key are public client settings. Service-role and setup credentials stay server-side and must never use a `NEXT_PUBLIC_` variable.

## One-time Owner setup
1. Apply `supabase/migrations/202612250001_owner_profiles.sql` to the connected Supabase project.
2. Enable email confirmation in Supabase Auth and configure the production URL as an allowed redirect URL.
3. Set `OWNER_SETUP_ACCESS_SECRET` (at least 32 random characters), `FIRST_OWNER_SETUP_EMAIL`, and the existing Supabase server credentials in the deployment environment. Keep all setup secrets server-side.
4. Visit `/setup-admin`. The browser's native Basic Auth prompt uses username `owner-setup` and the configured access secret; there is no setup-token field in the form.
5. Submit the allowlisted email and password. The Owner remains pending until the Supabase verification link is used. The database enforces a single permanent Owner profile, and the Owner has no employee ID.

The setup route is intentionally unavailable until both setup environment variables are configured. Setup also fails closed if any existing `profiles` row has role `admin`; it will not create a second Admin alongside a legacy account. The migration adds a separate private `owner_profiles` record and a compatibility `profiles` row with role `admin`; it does not migrate or alter existing Admin profiles.

**Schema review required before merging/applying:** this repository does not include the Supabase `profiles` table definition, generated database types, or its RLS/policy history. The separate `database/migrations/001_initial_schema.sql` describes a legacy MySQL schema and is not evidence of the current Supabase schema. Confirm the `profiles.employee_id` column, Auth trigger compatibility, grants, and how any existing Admin should be adopted before applying the Owner migration. The partial unique key on `owner_profiles` limits that table to one Owner; it does not independently prohibit legacy or direct-created `profiles.role='admin'` rows.

## Implemented in this iteration
- Responsive branded shell, role-based navigation, login/logout, profile lookup.
- Protected one-time Owner setup with a singleton Owner profile, email verification, and email-based sign-in.
- Employee source capture/display, normalized employee IDs, and corrected password-reset authorization parsing.
- Live dashboard counts and scoped lead/project/follow-up reads.
- Lead creation using the existing `public.leads` schema.
- Follow-up completion, employees/teams/notifications/audit/profile read views.
- Finance pages are deliberately read/write limited until protected RPCs and ledger views are verified.

## Remaining work
The provided guide describes additional workflows including lead activity history, duplicate checking, reassignment, deal conversion, artist assignment/progress, commission versioning and approval, client receipts, payouts, team membership, file permissions, project chat, ratings, leaderboards, reports, templates, and settings. These must be implemented against verified database functions and RLS policies before enabling financial or privileged mutations. AI assistant is later scope per the guide.
