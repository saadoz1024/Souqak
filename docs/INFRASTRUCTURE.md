# Who runs Souqak and where it runs

## Decisions and ownership

The human owner has final authority over product decisions, spending, access, releases and customer contact. The Head is the highest AI coordination role. There is no independent AI CEO with approval rights.

| Reports to the Head | Responsibility | Planned specialist areas |
|---|---|---|
| Frontend vice head | Consistent screens, shared components and language direction | Website, vendor, supplier, investor and factory |
| Backend vice head | Business rules, data and integrations | Database, API, permissions and external services |
| Quality vice head | Independent checks before acceptance | Design review, user journeys and code review |
| Infrastructure vice head | Reproducible environments and release readiness | GitHub, deployment, cloud and monitoring |

The Head maintains the private roster and handoff links. A vice head checks an officer's work and escalates decisions to the Head. Officers assign scoped work to temporary task threads. Check the active handoff before editing. A thread's existence or a completed report does not authorize implementation or release.

## Local environment

| Component | State | Connection |
|---|---|---|
| Docker Desktop | Local Linux containers on WSL 2 | Shared by the worktrees on this PC |
| PostgreSQL 17 | Development database, named Docker volume | 127.0.0.1 port 55432 |
| Mailpit | Local SMTP capture and inbox | 127.0.0.1 ports 11025 and 18025 |
| GitHub | Public source repository | Review changes on branches and use pull requests |
| Figma | Design reference | Use the approved screen and state for each change |

Use the [Windows setup guide](../README.md) for local startup. The storefront and four dashboards run locally and in the protected [synthetic preview](https://souqak-test.onrender.com/). The staging branch controls that preview. See the [preview guide](TEST-PREVIEW.md) for its boundaries. There is no production environment. The local Postman collection contains examples only.

## Proposed application and hosting

Start with one TypeScript codebase and shared UI components. The five user-facing areas can share backend services. Keep authorization on the server and enforce data boundaries in PostgreSQL. Merchant access must come from authenticated membership. Test that one merchant cannot read or change another merchant's data.

Use Next.js with Node.js, Prisma and Better Auth. Run PostgreSQL locally. Treat public catalog images and private verification documents separately, with access-checked downloads for private files. Keep local mail and storage behind replaceable adapters.

After approval, Google Cloud Run can host the application, Cloud SQL can host PostgreSQL and Cloud Storage can hold files. Plan separate test and production credentials, backups, restore checks, DNS, logs, cost limits and a rollback rehearsal. No cloud purchase is needed to develop locally.

## Proposed first delivery

1. Independently review the infrastructure commit, then follow the main branch checks. The repository is public: GitHub requires the check `verify` on `main`, and the review rules rely on manual enforcement.
2. Confirm the first storefront frames, shared Arabic and English UI, empty results, loading and error behavior. Use synthetic products.
3. Demonstrate homepage to search to filters to product details. Check keyboard access, phone and desktop views. Keep payments off.
4. Define onboarding and catalog permissions before connecting merchant product creation to customer browsing. The supplier, investor and factory contracts require separate discovery.
