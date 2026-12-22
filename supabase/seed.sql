-- Local stack only (`npm run db:start` / `db:reset`; never pushed to a project): the secret the Sprintdeck server
-- signs organization credentials with (docs/plan-wielodostepnosc.md, decision 4). The same value is in
-- .env.example as SPRINTDECK_ORG_SECRET. A real project gets its own value in Vault (plan step 6).
select vault.create_secret('local-only-sprintdeck-org-secret-not-for-production', 'sprintdeck_org_secret',
                           'Sprintdeck organization credentials (local stack)');
