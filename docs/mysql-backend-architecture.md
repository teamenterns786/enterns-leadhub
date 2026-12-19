# EnternS LeadHub — Next.js + Node.js + MySQL backend

## Chosen architecture
- Keep the existing Next.js 15 / React 19 / TypeScript application.
- Use Next.js Route Handlers for server-side APIs.
- Use MySQL 8+ on Hostinger as the system of record.
- Use phpMyAdmin to inspect/manage the MySQL database; it is not the application backend.
- Keep database credentials server-only. Never expose them through NEXT_PUBLIC variables.
- Production branch and current Supabase integration remain unchanged during the migration.

## Database migration
Initial schema: `database/migrations/001_initial_schema.sql`.

Apply this only to a fresh staging database after checking that the Hostinger MySQL version supports InnoDB, JSON columns, and CHECK constraints. The schema uses DECIMAL for money, foreign keys, indexes, soft-delete fields where appropriate, and UTC timestamps.\n\nA checksum-tracked migration runner is available at `scripts/migrate.mjs`. It acquires a MySQL advisory lock, applies numbered SQL files in order, records checksums in `schema_migrations`, skips already-applied files, and refuses to run an edited migration. Run locally after creating `.env.local` from `.env.example` and entering the staging database credentials:\n\n```bash\nnode --env-file=.env.local scripts/migrate.mjs\n```\n\nDo not run the migration until the target database has been backed up and confirmed to be a new staging database. The runner executes SQL statements individually; current migrations must not contain stored procedures or `DELIMITER` blocks.

## Important business rules not yet finalized
1. Lead conversion: create a project automatically or require Admin review first.
2. Commission split: earlier working default is Artist 50%, Salesperson 20%, Company 30%; confirm whether this is still the default and enforce 100% total in application transactions.
3. Payout eligibility: milestone, client receipt, project completion, or Admin approval.
4. Salesperson visibility into converted project and payment information.
5. HR permission scope.
6. Project chat membership and historical access.
7. New employee visibility: joining date plus explicit assignments, not blanket access to all future projects.

## Security requirements
- Password hashing with Argon2id or bcrypt; never plaintext.
- Secure, HttpOnly, SameSite cookies; rotate/revoke sessions.
- Server-side RBAC and record-level authorization on every API.
- Validate inputs on the server; parameterized SQL/ORM only.
- Audit finance, permission, assignment, approval, and account changes.
- Private file storage; authorize every download.
- Do not trust UI visibility as an authorization control.

## Implementation sequence
1. Audit every existing Supabase query/auth/storage call and map it to a migration task.
2. Finalize schema and apply migrations to a staging MySQL database.
3. Add a server-only MySQL connection layer and API conventions.
4. Implement authentication/session handling and role/record permissions.
5. Migrate leads, clients, projects, employees, teams, finance, chat, notifications, files, and audit modules.
6. Add tests for role access, finance calculations, workflow transitions, and CRUD.
7. Verify Hostinger Node.js/Next.js runtime support for the exact plan before production deployment.

## Apply via phpMyAdmin (manual alternative)
1. Create a NEW database and database user in Hostinger hPanel.
2. Open phpMyAdmin for that database.
3. Select the database, choose Import, and upload the SQL migration file.
4. Check the import result and confirm tables, foreign keys, indexes, and seeded roles/permissions.
5. Do not put real customer data in a staging database unless it is protected and approved.

No real credentials or production records are included in this repository migration.
