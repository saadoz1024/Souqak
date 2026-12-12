# Souqak project facts

## People

The owner is the person directing the Souqak project. The owner decides product, design, releases and spending until a named delegate is recorded. GitHub access alone grants no approval rights.

## Project

| Fact | Value |
|---|---|
| Purpose | Saudi multi-vendor commerce platform |
| Repository | [saadoz1024/Souqak](https://github.com/saadoz1024/Souqak), private |
| Main branch | `main`, pull requests and independent review required |
| Current stack | Windows, WSL 2, Docker Desktop, PostgreSQL 17, Mailpit |
| Planned application | Next.js, TypeScript, Node.js, Prisma and Better Auth |
| Screen languages | Arabic RTL and English LTR. Use the [UI guide](docs/UI-SKILLS.md) on the storefront and all four dashboards. |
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
| Application and version page | Local synthetic preview on `feat/storefront` at `http://127.0.0.1:3000` when running. No deployed version page. |
| Test and live | None yet |
| Full suite and screen checks | On the storefront branch run `npm run typecheck`, `npm test`, `npm run build` and `npm run test:browser`. Reserve a free local test port and follow the screen checklists. |
| Release and rollback | No automation yet. Follow [deployment rules](docs/DEPLOYMENT.md) once targets exist. |

## Services and decisions

- On 2026-12-12 the owner selected the first Vendor, Supplier, Investor and Factory screens for local development. Match the approved Souqak Figma design or demonstrate a specific improvement against it. Selection permits local implementation. Record missing frame evidence and obtain separate screen acceptance.
- Use GPT-6.3 Astra with medium reasoning for every new short-lived task or review session. Keep permanent session settings unchanged. See [session rules](docs/SESSIONS-AND-OFFICERS.md).
- On 2026-12-12 the owner approved guest catalog browsing and search for published products from active stores only. A matching detail view follows the same read permission. Keep drafts, private records and all writes restricted. See [catalog access](docs/CODE-APPROVAL.md#guest-catalog-access).
- Database initialization uses a random local-only password protected by Windows DPAPI in `%LOCALAPPDATA%\Souqak\local-postgres.dpapi`. The named volume is `souqak-local_postgres_data`.
- GitHub and Figma use individual sign-ins. Keep the source design files, Postman examples, screenshots and authentication material out of Git.
- The Postman collection documents prior examples. No original backend source accompanied it. Validate requirements against approved screens before building endpoints.
- Target Google Cloud portability. No paid cloud account or hosted database is required for local work. Supabase, Resend and Cloudflare are unconnected. Defer Tap and all real transfers.
- GitHub declined private branch protection on the current plan. Apply the review and check rules manually until protection is available. Do not change repository visibility.

## Standing approvals

None for spending, enabling external services, changing access, sending messages, deleting data or releasing. The owner approved private repository creation under saadoz1024 and local environment preparation on 2026-12-12. These were one-time setup decisions.
