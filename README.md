# Souqak

Saudi marketplace with a storefront and separate vendor, supplier, investor and factory dashboards. This branch prepares development infrastructure. The application is still to be built.

## Local setup on Windows

Use Windows with hardware virtualization, WSL 2, Git and Docker Desktop with the Linux engine and Docker Compose v2 or newer. The helper expects the local desktop-linux Docker context and Windows PowerShell 5.1 or PowerShell 7. Use a shell where local scripts are allowed by the machine policy. If execution is restricted, consult the machine administrator. Do not disable the policy.

Start Docker Desktop. Confirm the Linux engine is running and ports 55432, 11025 and 18025 are free before the first start. From the checked-out setup branch, run the following in PowerShell.

```powershell
.\tools\local.ps1 start
.\tools\local.ps1 check
.\tools\local.tests.ps1
```

The check starts a short-lived PostgreSQL client on the local Compose network, confirms password authentication and verifies a rollback. The temporary client exits after the check.

Use `.\tools\local.ps1 status` to see container health and `.\tools\local.ps1 stop` to stop the services without removing the database volume. After rebooting, run the start command again when needed.

- PostgreSQL listens on `127.0.0.1:55432`. The database is `souqak_dev`. The setup account `souqak_local` is for local administration only. Give the application a separate restricted role when implementing the schema.
- Mailpit captures messages sent to `127.0.0.1:11025`. Open [the local test inbox](http://127.0.0.1:18025) to inspect them. Only use synthetic messages. Mail is temporary.
- All worktrees on this machine share the same development containers. Coordinate restarts and schema changes in the handoff. Use isolated test databases when implementing automated tests.

The helper creates a random database password on first use. Windows protects the saved copy with DPAPI for the current user. Keep the encrypted file paired with the database volume. Compose supplies the password through a secret file inside the database container. Anyone with Docker administration rights can still access local data. Avoid printing resolved Compose configuration or container environment variables. Use made-up data only.

## Team workflow

For roles, current services and the cloud plan, see [Souqak infrastructure](docs/INFRASTRUCTURE.md). Read [the rules](AGENTS.md), [project facts](PROJECT.md) and [roster](ROSTER.md) before taking a task. See [infrastructure progress](handoffs/infrastructure.md) for current checks and outstanding work.
