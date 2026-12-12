# Local infrastructure

- Status: checked locally, waiting for independent review
- Branch: chore/local-infrastructure
- Worktree: .worktrees/infrastructure
- Base: b42b7df on origin/main
- Updated: 2026-12-12, Asia/Amman

## Scope

Prepare the local database and mail sandbox, project rules, roster and a reproducible Windows startup command. No application features or permanent database tables.

## Ownership

Setup owns the root documents, templates, docs, handoffs, .gitignore, local Compose manifest and tools/local.ps1 on this branch. No officers have started. No live data or external account credentials belong here.

## Approvals

The owner requested local setup and a private repository under saadoz1024. No spending, production release, external mail or new external services are approved.

## Results

GitHub initialized the private main branch. All setup changes belong to the separate setup branch. The raw user inputs remain outside version control. WSL 2 and Docker Desktop work after the Windows restart. Docker stores the Linux disk on D:. The encrypted development credential is outside the repository.

Tested a PostgreSQL transaction with a savepoint and rollback, SMTP delivery to the local inbox, and loopback-only port bindings. The PowerShell helper stopped and restarted both containers and checked database and email health. No application screen, hosted database, cloud deployment or external integration exists yet.

## Next step

Review this branch independently before merging. GitHub returned HTTP 403 for private branch protection on the current plan. Keep the repository private and retain the review requirement. Separate officer sessions have not started.
