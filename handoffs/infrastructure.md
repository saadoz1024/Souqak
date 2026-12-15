# Local infrastructure

- Status: checked locally, waiting for independent review
- Branch: chore/local-infrastructure
- Worktree: .worktrees/infrastructure
- Base: b42b7df on origin/main
- Updated: 2026-12-12, Asia/Amman

## Scope

Prepare the local database and mail sandbox, project rules, roster and a reproducible Windows startup command. No application features or permanent database tables.

## Ownership

Setup owns the root documents, templates, docs, handoffs, .gitignore, local Compose manifest and tools/local.ps1 on this branch. No live data or external account credentials belong here.

## Approvals

The owner requested local setup and a private repository under saadoz1024. No spending, production release, external mail or new external services are approved.

## Results

GitHub initialized the private main branch. All setup changes belong to the separate setup branch. The raw user inputs remain outside version control. WSL 2 and Docker Desktop work after the Windows restart. Docker stores the Linux disk on D:. The encrypted development credential is outside the repository.

Tested a PostgreSQL transaction with a savepoint and rollback, SMTP delivery to the local inbox, and loopback-only port bindings. The PowerShell helper stopped and restarted both containers and checked database and email health. No application screen, hosted database, cloud deployment or external integration exists yet.

## Next step

Review this branch independently before merging. GitHub returned HTTP 403 for private branch protection on the current plan. Keep the repository private and retain the review requirement. The Head and four vice heads have completed their initial reports.

## Review follow-up

This setup worktree owns the local check, its regression checks, README, secrets configuration, ignore rules and session onboarding corrections. The Head owns the separate local roster and its private links. The four vice heads finished their initial read-only reports. By 15 December 2026 the repository included the storefront, dashboards and server modules. The protected staging preview serves synthetic data. See [project facts](../PROJECT.md) for current scope.

## Local checkpoint

- The revised PowerShell check verifies the sequence 4, 3, 4 across a savepoint and rollback. It finishes with a rollback of the entire temporary transaction.
- Nested PNG inputs are ignored by default. The roster instructions preserve assignments. The README covers workstation prerequisites. Docker uses a mounted secret for PostgreSQL.
- Ran the regression check before and after the fix. It failed as expected before the changes and passed afterwards. A missing-credential simulation refused to start against the existing database volume.
- Restarted the two local services. PostgreSQL retained its named volume. Mailpit received a synthetic email at the loopback endpoint. All three ports were bound to loopback.
- This machine has a working setup. A second clean Windows installation and hosted services have not been tested.
- Use the revised branch helper for local services. Earlier coordination branches still reference the old database configuration. Refresh from the reviewed setup before using their startup helpers.
- The next project decision is the first screen journey. See [the infrastructure map](../docs/INFRASTRUCTURE.md) for the proposed order.

## Independent review follow-up

The review of 4020d93 found no PR blockers. It identified a local trust connection that could bypass password validation. The revised check requires a readable nonempty secret, connects from a temporary client on the Compose network and verifies SCRAM authentication and distinct network addresses before accepting the results. The public-facing planning snapshot in the private repository omits all session links. The actual session roster stays with the Head. Local Markdown links were checked after correcting the imported rules index. Recheck the final commit before merging.
