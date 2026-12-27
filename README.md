# EnternS LeadHub

EnternS LeadHub is a Next.js App Router application backed exclusively by **Supabase Auth and Supabase PostgreSQL**. Supabase is the single source of truth for authentication, employee profiles, leads, clients, projects, follow-ups, finance records, notifications, teams and audit history.

## Stack

- Next.js 15, React 19 and TypeScript
- Supabase Auth for Owner and employee sign-in, sessions and password management
- Supabase PostgreSQL for all application records
- PostgreSQL Row Level Security (RLS) for record-level access control
- Supabase RPC functions for protected multi-table workflows and privileged operations

There is no MySQL or TiDB runtime, database driver, connection pool, migration runner or fallback.

## Environment variables

Configure these in Vercel for Production and Preview:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser-safe Supabase publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key for protected Admin APIs and Owner bootstrap |
| `OWNER_SETUP_ACCESS_SECRET` | Random secret of at least 32 characters protecting one-time Owner setup |
| `FIRST_OWNER_SETUP_EMAIL` | The one email address allowed to register the permanent Owner |

Never expose `SUPABASE_SERVICE_ROLE_KEY` or `OWNER_SETUP_ACCESS_SECRET` through a `NEXT_PUBLIC_` variable. Do not commit real credentials.

## One-time Owner setup

1. Enable email confirmation in Supabase Auth.
2. Configure the production domain as an allowed redirect URL in Supabase Auth.
3. Set all five environment variables above in the Vercel project.
4. Generate a strong random `OWNER_SETUP_ACCESS_SECRET` (at least 32 characters).
5. Set `FIRST_OWNER_SETUP_EMAIL` to the intended permanent Owner mailbox.
6. Redeploy the Vercel project.
7. Open `/setup-admin`. The browser's native Basic Auth prompt uses username `owner-setup` and the configured setup secret.
8. Submit the allowlisted email and a strong password, then complete the email verification link.

The database creates the Owner Auth identity and profile through the `register_owner_profile` RPC. The Owner is activated after email verification. Database constraints and triggers enforce a single permanent Owner/Admin identity and prevent employee accounts from receiving Admin privileges.

## Authentication and authorization

- Employees sign in using their Employee ID; the app maps it to the internal `@enterns.local` Auth email.
- The permanent Owner signs in using the allowlisted email address.
- Supabase Auth manages password hashes, sessions, refresh and sign-out.
- The app reads the signed-in user's `profiles` row and checks the active Owner RPC before granting Admin UI access.
- RLS remains the authoritative data-access boundary. UI navigation and client-side filters are not security controls.
- Server-only employee-management endpoints validate the caller's Supabase access token and require an active permanent Owner profile before using the service-role client.

## Database migrations

SQL migrations are maintained in `supabase/migrations/`. Review each migration before applying it to a production database. The current project already has the Owner profile, lead conversion, duplicate checking and employee-management schema changes applied/under verification.

The live Supabase project is the source of truth. Do not create a parallel MySQL/TiDB database or restore the retired MySQL schema.

## Current application modules

Implemented Supabase-backed areas include sign-in, Owner setup, role-scoped dashboard and data reads, lead creation and management, lead activity history, follow-ups, lead conversion to clients/projects, project delivery updates, employee creation/status/password management, notifications, profile editing, reports and audit views.

Finance writes remain deliberately restricted until the protected ledger workflows and approvals are fully verified. AI assistant, chat, file uploads, client ratings, full leaderboard, templates and additional reporting workflows may still require implementation; do not treat navigation placeholders as completed features.

## Verification before production use

- Run `npm run lint` and `npm run build`.
- Verify Owner registration, email verification, login and logout.
- Test each role against both allowed and forbidden records.
- Verify employee create, freeze, unfreeze, soft-delete and password reset.
- Verify lead creation, duplicate checks, assignment, follow-ups and conversion.
- Run Supabase database advisors and review RLS policies, SECURITY DEFINER functions and grants.
- Confirm all required Vercel environment variables are configured before deployment.
