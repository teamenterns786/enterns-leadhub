# EnternS LeadHub

Next.js App Router + TypeScript workspace for EnternS, styled from the supplied staging HTML and brand guide.

## Connected services
- Supabase Auth uses Employee ID mapped to the existing `@enterns.internal` email convention.
- PostgreSQL reads use the signed-in user's Supabase session and existing RLS policies.
- Vercel project environment contains only the Supabase URL and publishable key. Never put service-role or secret keys in NEXT_PUBLIC variables.

## Implemented in this iteration
- Responsive branded shell, role-based navigation, login/logout, profile lookup.
- Live dashboard counts and scoped lead/project/follow-up reads.
- Lead creation using the existing `public.leads` schema.
- Follow-up completion, employees/teams/notifications/audit/profile read views.
- Finance pages are deliberately read/write limited until protected RPCs and ledger views are verified.

## Remaining work
The provided guide describes additional workflows including lead activity history, duplicate checking, reassignment, deal conversion, artist assignment/progress, commission versioning and approval, client receipts, payouts, team membership, file permissions, project chat, ratings, leaderboards, reports, templates, and settings. These must be implemented against verified database functions and RLS policies before enabling financial or privileged mutations. AI assistant is later scope per the guide.
