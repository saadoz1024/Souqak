# Head coordination

Updated 2026-12-12, 19:44 Asia/Amman. Local only. Keep this branch and its private session links off remotes.

## Head

Active on `docs/head-coordination` in worktree `docs-head-coordination-a198912fe3e54b47`. Owns only the roster, handoff index and this file.

On 2026-12-12 at 19:14 Asia/Amman the owner directly activated all four vice heads, requested all 15 permanent officers and authorized the local build. The Head verified the original owner message in T3. This replaces the initial read-only scope and the reading status in the shared planning snapshot.

Only the Head raises necessary questions and decisions with the owner, exclusively in this Head coordination thread. Officers and task sessions work in parallel and report to their assigned vice head. Each vice head checks the results and reports to the Head. The owner retains final authority.

## Project board

On 2026-12-12 the owner authorized the project skill PR and worktree updates. Independent review found two blockers, then approved the fixes at `3aa4a94`. [PR #2](https://github.com/saadoz1024/Souqak/pull/2) merged to main as `5f478e3`. The setup coordinator preserved the seven original files before updating the primary checkout. The Head independently matched every backup file to `c1ab0f9`.

The Head checked ancestry, identical skill trees, whitespace and four passing regression tests each on main, Head, four vice heads and all 15 officer branches. All 84 test executions passed. The [local board](../docs/track-board/Souqak.html) and [track log](../docs/SOUQAK-TRACK.md) stay private. No external artifact service was connected.

## Local build

The setup coordinator opened the 15 officer sessions and integrates the first storefront under Frontend. Infrastructure coordinates primary checkout tasks. The Head coordinates reviews and owner decisions.

The [local storefront](http://127.0.0.1:3000) runs from `feat/storefront` in `.worktrees/storefront`. Code revision `792c281` passed the production build, 11 unit tests and 30 Chrome tests. The subsequent `a0e2546` update changes only the plan and handoffs. The Head opened the Arabic journey and verified the displayed price and restored search results. Frontend and Quality confirmed the local demo has no remaining material blockers.

Next, check visual differences with the remaining Figma references and complete accessibility and screen-state review. The Figma limit constrained comparisons. Alexandria substitutes for the original font. English and phone layouts are adaptations. The footer, filters and gallery are simplified. Product variants and full information tabs remain open. Sequential two-tab interactions passed. Simultaneous writes are unverified. No screen approval, application push or deployment occurred.

Follow the Figma Website UI reference for an Arabic RTL storefront with English LTR. Cover home, search, categories, filters and product details. Use synthetic data only. Check phone, desktop, keyboard navigation, loading, empty results and errors in both languages. Screen review and acceptance remain separate.

Local development can proceed while setup review continues. Exclude checkout and payment features. No authority to push this branch, merge, spend, change accounts or access, contact customers or release.

## Setup review

Inspected setup commit `0281fa11095e5b959f4bdd175302cc89583759e5` with `git show`. Draft PR #1 remains separate from the build. Final review, approval and merge are pending. Repeat checks and scans on the exact candidate. This private checkout retains the original helper. Use the revised setup branch for local service operations.

The revision protects nested PNGs, preserves existing rosters, documents workstation prerequisites and mounts a database secret. Its helper checks SCRAM from a separate client and asserts stock returns from 3 to 4 after a savepoint rollback (4 → 3 → 4). The earlier manual test is separate. The setup handoff reports regression and restart checks, missing-credential protection and synthetic mail delivery. The Head did not rerun them here. A second clean Windows installation remains untested.

## Officer reports

On 2026-12-12 the Head read all 15 original orientation reports and checked the reporting lines, session links and role branches against T3 and Git. Every `officers/<role>` branch pointed to `0281fa1`. All reports covered evidence, a risk or dependency and a proposed deliverable. All 15 passed and are active within scope. Active means available when assigned. No continuous work or further authorization is implied.

Frontend has six officers including Design System, which the shared snapshot omitted. Backend has four, Quality three and Infrastructure two. See the [private roster](../ROSTER.md) for individual links and start dates. The proposals below are for future assignments.

| Area | Role | Evidence and proposed work |
|---|---|---|
| Frontend | `website` | Website UI found no storefront. Map home, search and details in both languages and confirm guest access and screen references. |
| Frontend | `vendor` | Vendor has no dashboard yet. Define catalog fields, ownership and publication states that govern storefront visibility. |
| Frontend | `supplier` | Supplier has no screens yet. Map bilingual product flows and isolate each supplier’s orders, factory requests and documents. |
| Frontend | `investor` | Investor analytics need agreed metrics and read permissions. Use clearly labelled simulations in a bilingual mockup. |
| Frontend | `factory` | Factory workflows need scoped attachment and status permissions. Map production requests using synthetic data. |
| Frontend | `design-system` | Design System spans all five surfaces. Propose shared typography, spacing, colours and controls for both directions and screen sizes. |
| Backend | `database` | Database found PostgreSQL 17 with no catalog schema. Model translations, publication and merchant ownership and test isolation. |
| Backend | `api` | API found no backend. Define bilingual browse and detail responses, validation and errors once guest access is settled. |
| Backend | `permissions` | Authentication and permissions flagged the sign-in rule. Map catalog reads, merchant membership and cross-merchant denial tests. |
| Backend | `integrations` | Integrations confirmed local Mailpit settings. Separate public catalog images from permission-checked private documents. |
| Quality | `design-review` | Design review needs approved frames and a running build. Check both languages, five states, contrast, focus and 44 px targets at 390 × 844 and 1366 × 900. |
| Quality | `functional-tests` | Functional testing needs stable synthetic product IDs and prices. Plan Playwright coverage of search, combined filters, empty results and back navigation. |
| Quality | `code-review` | Code review flagged manual enforcement. Define blocking criteria for permission, secret and regression findings. Orientation included no code review. |
| Infrastructure | `deployment` | GitHub and deployment flagged missing branch protection. Check branch freshness, scans and independent review on the exact commit. |
| Infrastructure | `cloud` | Cloud and monitoring found no hosted environment. Plan local latency and error metrics without personal data, raw queries or sensitive URLs. |

**Open dependency.** The [server rules](../docs/CODE-STYLE.md) require sign-in. No guest exception has been approved. Synthetic local browsing can proceed. Before exposing an anonymous API, resolve guest permissions through the Head. Recommend read-only access to published catalog data with private and unpublished records excluded.

## Initial Head and vice head reports

All five sessions started and reported on 2026-12-12 from setup commit `32807401cb077119db335baef91ae0057009999a`. The Head verified each report in T3. The [roster](../ROSTER.md) records the links and branches. The observations below describe that original revision.

### Head review

Reviewed the 23 setup files against `origin/main` at `b42b7df`. Whitespace and secret/customer-data checks passed. The five root PNGs and local Postman collection were ignored and untracked. Both local service checks passed with loopback bindings. The rollback claim is qualified under Quality below.

At review, main contained only the README. The original setup needed clearer workstation prerequisites and a way to avoid placing the database password in container metadata. See [setup review](#setup-review) for the revisions.

## Frontend

`coordination/vice-frontend` confirmed five Figma pages via MCP. Website UI `1:15`, Vendor `1:34833`, Supplier `1:80226`, Investor `1:91640` and Factory `1:96501`. Website metadata covers home, search, categories, filters and product details. Responsive layouts, translations and dashboard workflows remain unverified. No frontend or screen tests exist.

Frontend proposed mapping the storefront journey to reference frames for owner review. Plan shared navigation and components, Arabic RTL and English LTR, phone and desktop checks and synthetic data. Defer checkout and payments.

## Backend

`coordination/vice-backend` counted 70 historical requests offline. Vendor authentication, registration lookups, onboarding and catalog account for 4, 3, 10 and 34. Customer registration, favorites, cart and other customer requests account for 4, 3, 5 and 6. One was ungrouped. No backend source or dedicated Supplier, Investor or Factory groups were found. The examples remain unvalidated.

Backend proposed vendor sign-in through onboarding, store setup and first product creation. After scope and screens are agreed, define membership, onboarding states, catalog relationships, validation and errors. Map separate store, document and catalog read/write permissions. Derive membership from the authenticated session and test cross-merchant denial on the server and in the database.

## Quality

`coordination/vice-quality` reviewed all 23 files and confirmed the setup commit directly follows main. PowerShell syntax, whitespace and manual secret/customer-data checks passed. Quality did not repeat runtime tests. Quality identified three issues addressed in the revised setup.

1. [Ignore rules](../.gitignore#L3) cover root PNGs only. Nested screenshots could still be tracked.
2. [The helper](../tools/local.ps1#L50-L53) checks stock before rollback. It issued rollback successfully but never queried the restored state. The earlier manual inventory savepoint test in the [setup handoff](infrastructure.md) is separate evidence.
3. [Session startup instructions](../docs/SESSIONS-AND-OFFICERS.md#L58) could overwrite the roster. The template needed a guard against replacing existing assignments.

## Infrastructure

`coordination/vice-infrastructure` verified the setup branch matched its remote, one commit ahead of main. Docker Desktop Linux, PostgreSQL 17.12 and Mailpit 1.35.0 were healthy. Status, transaction, Mailpit API and whitespace checks passed. Ports were loopback-only. SMTP delivery was not retested. The [earlier setup job](infrastructure.md) remains on `chore/local-infrastructure` with its own history.

At report time there was no open setup PR. GitHub returned 403 for private branch protection. Keep the repository private and enforce review and checks manually. The setup coordinator reported a prior Gitleaks scan of the original commit. Rescan every revision. A local health/version endpoint and restricted application permissions were proposed for a future milestone.
