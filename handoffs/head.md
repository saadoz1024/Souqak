# Head coordination

Updated 2026-12-12, 19:01 Asia/Amman. Local only. Keep this coordination branch and its private session links off remotes.

All five sessions started and reported on 2026-12-12 from setup commit `32807401cb077119db335baef91ae0057009999a`. The Head verified each first report against the original T3 thread. See the [roster](../ROSTER.md) for links and branches. The four permanent vice heads remain in reading mode pending Head review and explicit activation.

Approval covered four read-only reports. It grants no authority to spend, merge, change access or settings, start implementation, contact customers or release. No officer or task assignments have been issued.

## Head

Active on `docs/head-coordination` in worktree `docs-head-coordination-a198912fe3e54b47`. Owns only the roster, handoff index and this file. No tables or running application.

Reviewed the 23 setup files against `origin/main` at `b42b7df`. Whitespace and secret/customer-data checks passed. The five root PNGs and local Postman collection were ignored and untracked. Both local service checks passed with loopback bindings. The rollback claim is qualified under Quality below.

At review, main contained only the README. Branches cut from it would miss the rules and helper. Resolve setup review before branching for implementation. Document PowerShell and Docker prerequisites and test a clean workstation. Evaluate file-based credential delivery because [Compose](../compose.local.yaml#L8) puts the database password in container metadata despite Windows protection of the saved copy.

## Frontend

`coordination/vice-frontend` confirmed five Figma pages via MCP. Website UI `1:15`, Vendor `1:34833`, Supplier `1:80226`, Investor `1:91640` and Factory `1:96501`. Website metadata covers home, search, categories, filters and product details. Responsive layouts, translations and dashboard workflows remain unverified. No frontend or screen tests exist.

Proposed next step after activation is to map the storefront journey to reference frames for owner review. Plan shared navigation and components, Arabic RTL and English LTR, phone and desktop checks and synthetic data. Defer checkout and payments.

## Backend

`coordination/vice-backend` counted 70 historical requests offline. Vendor authentication, registration lookups, onboarding and catalog account for 4, 3, 10 and 34. Customer registration, favorites, cart and other customer requests account for 4, 3, 5 and 6. One was ungrouped. No backend source or dedicated Supplier, Investor or Factory groups were found. The examples remain unvalidated.

Backend proposed vendor sign-in through onboarding, store setup and first product creation. After scope and screens are agreed, define membership, onboarding states, catalog relationships, validation and errors. Map separate store, document and catalog read/write permissions. Derive membership from the authenticated session and test cross-merchant denial on the server and in the database.

## Quality

`coordination/vice-quality` reviewed all 23 files and confirmed the setup commit directly follows main. PowerShell syntax, whitespace and manual secret/customer-data checks passed. Quality did not repeat runtime tests. Three findings remain open before a setup PR.

1. [Ignore rules](../.gitignore#L3) cover root PNGs only. Protect nested reference screenshots and test both locations.
2. [The helper](../tools/local.ps1#L50-L53) checks stock before rollback. It issued rollback successfully but never queried the restored state. Add an explicit state assertion. The earlier manual inventory savepoint test in the [setup handoff](infrastructure.md) is separate evidence.
3. [Session startup instructions](../docs/SESSIONS-AND-OFFICERS.md#L58) could overwrite the roster. Copy the template only when the roster is absent.

## Infrastructure

`coordination/vice-infrastructure` verified the setup branch matched its remote, one commit ahead of main. Docker Desktop Linux, PostgreSQL 17.12 and Mailpit 1.35.0 were healthy. Status, transaction, Mailpit API and whitespace checks passed. Ports were loopback-only. SMTP delivery was not retested. The [earlier setup job](infrastructure.md) remains on `chore/local-infrastructure` with its own history.

At report time there was no open setup PR. GitHub returned 403 for private branch protection. Keep the repository private and enforce review and checks manually. The setup coordinator reported a prior Gitleaks scan of the original commit. Rescan every revision. A local health/version endpoint and restricted application permissions were proposed for a future milestone.

## Recommended order

1. Review the open setup findings with Infrastructure and Quality before activation or any work assignment.
2. After authorized fixes, verify fresh startup, restart persistence, missing-credential handling, loopback bindings, restored database state and synthetic SMTP delivery. Repeat whitespace, Gitleaks and customer-data checks and independent review on the exact revised commit. Keep any setup PR separate from this local branch.
3. Seek an owner decision on the first journey. Recommend storefront browsing with synthetic data first, then vendor onboarding and catalog creation. Align screen approvals, contracts, permissions and acceptance tests before implementation. No milestone has been selected here.
