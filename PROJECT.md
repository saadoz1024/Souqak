# Souqak project facts

## People

The owner is the person directing the Souqak project. The owner decides product, design, releases and spending until a named delegate is recorded. GitHub access alone grants no approval rights.

## Project

| Fact | Value |
|---|---|
| Purpose | Saudi multi-vendor commerce platform |
| Repository | [saadoz1024/Souqak](https://github.com/saadoz1024/Souqak), public: everyone can read what is pushed, also branches, pull requests and comments |
| Main branch | `main`, pull requests and independent review required |
| Current stack | Windows, WSL 2, Docker Desktop, PostgreSQL 17, Mailpit |
| Application | Next.js, TypeScript and Node.js with synthetic local identity and separate database modules |
| Screen languages | Arabic RTL and English LTR. Confirm final translation coverage during screen review. |
| Business time zone | Asia/Riyadh. Local development handoffs use Asia/Amman. |
| Worktrees | `.worktrees/<task>` under the primary checkout, one branch per task |
| Planning | [Officer roster](ROSTER.md) and [handoffs](handoffs/README.md) |

## Environments and commands

| Job | Address or command |
|---|---|
| Local setup | Start Docker Desktop and run `.\tools\local.ps1 start` in PowerShell |
| Quick checks | `.\tools\local.ps1 check` and `git diff --check` |
| Service status | `.\tools\local.ps1 status` |
| Local shutdown | `.\tools\local.ps1 stop` keeps the database volume |
| Local PostgreSQL | `127.0.0.1:55432`, database `souqak_dev` |
| Local email | SMTP `127.0.0.1:11025`, [Mailpit](http://127.0.0.1:18025) |
| Application and version page | [Local development](README.md#start-development) |
| Test and live | Protected synthetic Render staging. No production release. |
| Full suite and screen checks | Follow the [preview guide](docs/TEST-PREVIEW.md) and screen checklists. |
| Release and rollback | Reviewed staging branch updates deploy to Render. Follow [deployment rules](docs/DEPLOYMENT.md). |

## Services and decisions

- Database initialization uses a random local-only password protected by Windows DPAPI in `%LOCALAPPDATA%\Souqak\local-postgres.dpapi`. The named volume is `souqak-local_postgres_data`.
- GitHub and Figma use individual sign-ins. Keep the source design files, Postman examples, screenshots and authentication material out of Git.
- The Postman collection documents prior examples. Use the current server modules as the implementation reference. Validate requirements against approved screens before building endpoints.
- Target Google Cloud portability. No paid cloud account or hosted database is required for local work. Supabase, Resend and Cloudflare are unconnected. Defer Tap and all real transfers.
- The repository is public. GitHub protects `main`: the check `verify` must pass. Keep applying the review rules manually. Do not change repository visibility.

## Standing approvals

None for spending, enabling external services, changing access, sending messages, deleting data or releasing. The owner approved private repository creation under saadoz1024 and local environment preparation on 2026-12-12. On 15 December the owner authorized GitHub organization, reviewed PR merges and protected Render staging automation. These permissions exclude spending, production releases and access changes.
