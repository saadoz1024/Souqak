# Protected Hostinger staging

- Status: awaiting independent review and host approval
- Branch: `t3/protected-hostinger-staging`, based on `ff40d516b9cee73a50173b79a1bae41dbe14ce81`
- Running version: local production build only
- Updated: 20 December 2026, Amman

Prepare the existing main preview for synthetic testing on Hostinger. The deployment files are in `deploy/hostinger/`. `tools/hostinger-preview.mjs` uses the existing gate and hosted origin. Regression coverage is in `tests/render-preview.test.mjs` and `tests/render-production.mjs`. There are no database changes.

Head should review the local commit, then approve the exact merged main revision and the separate host configuration before rollout. Confirm the assigned hostname is unused, has no overlap with existing routes, and supports trusted HTTPS. Confirm the host loopback port is free and provision the runtime secret privately. Follow the [deployment and rollback runbook](../docs/HOSTINGER-STAGING.md). The first rollout uses existing DNS and leaves existing CRM services and the project domain alone.

Local checks passed with Node 24.10.0. Typecheck, 308 Node tests, four track-board tests and the Next.js production build passed. Both protected modes passed the production HTTP smoke test. The Hostinger executable also passed loopback checks with production-only dependencies. Compose validation confirmed the single service and loopback port.

Docker Desktop's Linux engine was unavailable on the implementation host. The Linux image build, container networking, existing Caddy integration and Hostinger HTTPS checks remain deployment validation items. UI browser tests and database checks were outside this infrastructure change.
