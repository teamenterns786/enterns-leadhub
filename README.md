# EnternS LeadHub

Next.js App Router + TypeScript workspace for EnternS, using Supabase Auth and PostgreSQL through the Supabase client.

## Local setup

1. Use Node.js 20.9+.
2. Run `npm install`.
3. Copy `.env.example` to `.env.local` and set the Supabase project URL and publishable key.
4. Run `npm run dev`.

## Current implementation

- EnternS brand shell and responsive dashboard based on the supplied staging preview and brand guide.
- Supabase email/password authentication and active-profile lookup.
- Dashboard counts and latest leads, projects, and salesperson follow-ups are queried from PostgreSQL through Supabase and remain subject to database RLS.
- Role-specific navigation for Admin, Salesperson, Artist, and HR.

This is the dashboard foundation, not the full LeadHub feature set. Finance totals and write actions are intentionally not exposed until their existing protected database RPCs and audit rules are wired and verified. Never add a service-role key to browser environment variables.
