# Souqak

Souqak is a bilingual marketplace prototype for shoppers, vendors, suppliers, investors and factories. The local demo uses synthetic records. Customer sign-in, ordering and real payments are not enabled.

## Start development

Use Node 24.10 or newer in the 24.x line. In PowerShell, run these commands from the repository root.

```powershell
npm.cmd ci --include=dev
$env:SOUQAK_DASHBOARD_ORIGIN = 'http://127.0.0.1:3160'
$env:SOUQAK_LOCAL_APPEARANCE = '1'
npm.cmd run dev -- --webpack --port 3160
```

Open the [shop](http://127.0.0.1:3160/) or [dashboard directory](http://127.0.0.1:3160/dashboards). Start at [Vendor home](http://127.0.0.1:3160/vendor/home) before opening Store appearance. Local publication lasts for the demo session. The development server refreshes when files in this checkout change. Restart it for environment changes. Other branches need to be integrated before their changes appear here.

## Repository map

| Path | Responsibility |
| --- | --- |
| [app](app) | Next.js pages, layouts and [HTTP routes](app/api) |
| [components](components) | Storefront, [business dashboards](components/dashboards) and [shared UI](components/ui) |
| [lib](lib) | Catalog, filters, guest storage and application rules |
| [lib/server](lib/server) | Server-side identity, merchant access, inventory and basket modules |
| [db/migrations](db/migrations) | Ordered database changes for isolated test environments |
| [public](public) | Storefront media |
| [tests](tests) | Node, browser and database checks |
| [scripts](scripts) and [tools](tools) | Local catalog and protected preview launchers |
| [.cloud](.cloud/README.md) | Hosting boundaries and recovery guide |
| [.claude/agents](.claude/agents/README.md) and [worker guide](docs/workers/README.md) | Responsibilities, task ownership and review |
| [.claude/skills](.claude/skills) | Reusable project tooling |

## Optional Windows development services

The storefront demo runs independently of Docker. For an isolated local database and mail sandbox, see [project settings](PROJECT.md) and [infrastructure](docs/INFRASTRUCTURE.md). The Windows helper uses Docker Desktop with Linux containers, Windows PowerShell and a local protected credential. Use Docker Compose with support for --wait and --wait-timeout. Check availability of ports 55432, 11025 and 18025 first.

Start and check both services from the repository root when authorized. The helper verifies the database with an authenticated client. Stop keeps the named volume.

~~~powershell
.\tools\local.ps1 start
.\tools\local.ps1 check
.\tools\local.ps1 status
.\tools\local.ps1 stop
~~~

## Check a change

Run `npm.cmd test` and `npm.cmd run typecheck`. The default test command covers TypeScript unit tests. See the [preview guide](docs/TEST-PREVIEW.md) for a clean production build and serial browser checks. Use a separate checkout for production builds while development is running.

Database integration tests require separate dependencies and disposable fixtures. With the reviewed PGlite 0.3.14 test dependency available in an isolated environment, run the following from the project root.

```powershell
node --test tests/shopper-basket.mjs tests/inventory.mjs tests/basket-price-inventory.mjs
```

The price and availability checks operate on persisted test baskets. The storefront still uses a device basket. Passing embedded database tests does not establish native concurrency behavior.

## Review workflow

Start independent changes in separate branches from the agreed base. Record the exact revision and test evidence in each pull request. Keep generated captures, operational credentials, local boards and worker session history outside Git. Merge into `main` only after independent review and required checks.
