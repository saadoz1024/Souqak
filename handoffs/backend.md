# Backend coordination

- Status: active, reporting to the Head
- Owner: Backend Vice Head
- Branch and worktree: locate `coordination/vice-backend` with `git worktree list`.
- Base: `28add0e8` including main at `5f478e3`.
- Updated: 2026-12-12 20:06 Asia/Amman
- Scope: A3 and E5 reference integration, A4 portable projection, this handoff and the local test plan. No persistent tables or live services.

## Current status

Verified the owner's 2026-12-12 decision directly. Guests may browse and search published products from active stores only. The same visibility applies to detail. Drafts, private data and writes remain restricted. The Head owns project rule changes.

Use a local request handler for guest reads. A separate executable policy proposal uses trusted synthetic memberships and server-owned records. Private input can specify only action and target ID. The only mutation is publishing an owned draft in memory. The SQL checks use temporary fixtures in a rolled-back transaction. No production authorization or sign-in integration.

## A3 local guest handler

`handleCatalog(request, entries)` in `lib/catalog-handler.ts` returns a Web Response in process. No listener or external route exists here. It restricts reads before search, counting and detail lookup. It drops malformed records and ambiguous visible slugs. Private metadata is omitted even inside translations.

| Operation | Result |
|---|---|
| `GET /catalog` | `{ products, count }` with optional Arabic or English `q`, exact `category`, inclusive `minHalalas` and `maxHalalas` in integer SAR halalas |
| `GET /catalog/:slug` | `{ product }` or the same 404 for hidden and absent products |
| Other methods or invalid filters | 405 for non-GET, 400 for invalid filters |

Public fields are slug, Arabic and English name and description, category, brand, current and original price, image, rating and store.

## A4 portable projection

Frontend received **only** `d24d2cd8f6a93dc7f5cad897937f96b0aed003f1` for integration after QA. This commit changes `lib/catalog.ts` and its two test files. The existing `queryCatalog` in the storefront calls `publicCatalog(entries)` before filtering or lookup. Keep that call for server rendering and the existing GET route. No new endpoint is needed.

Only an exact `/design/<product-slug>.webp` image is allowed. Treat this directory as public and keep private files out of it. Ignore hidden rows before checking duplicate slugs. Omit every ambiguous visible slug. Input comes from trusted catalog storage. No client-supplied membership, store status or publication flag is accepted.

The API officer supplied red tests at `da2eee1`. Backend aligned the local fixtures at `6c30995` and removed duplicate handler checks at `6fce722`. Those backend commits stay out of the storefront patch.

## E5 proposed private policy

`execute(data, session, input)` in `lib/merchant.ts` applies the following rules in memory. The session identifies the authenticated user and selected merchant. Both it and the data must come from trusted server code. The caller supplies only the action and target ID, omitting the ID for metrics. Denied, missing and malformed commands return `null`.

Require one active membership for that user and merchant, an explicit permission and matching ownership from the stored row. Never combine grants across merchants. Duplicate matching memberships and ambiguous target IDs deny access.

| Permission | Local result |
|---|---|
| `vendor.catalog.read` | Owned product ID, slug and publication state |
| `vendor.catalog.publish` | Change an owned draft in an active store to published in the synthetic array only |
| `supplier.order.read` | Owned order ID and status |
| `supplier.document.read` | File ID only, also requires read access to the parent order |
| `investor.metrics.read` | Selected merchant's order count only, no write permission |
| `factory.request.read` | Owned request ID and status |
| `factory.attachment.read` | File ID only, also requires read access to the parent request |

`storageAccess` classifies metadata. Check the exact file kind, parent type, merchant, parent ID and key segments. Only a published product from an active store can have a public product image. Private files stay private. No bytes are served and no download links are issued.

## Verification

Candidate `0b0a0f8` passed 71 Node tests and 4 tracker tests. Quality independently checked that candidate. The scoped PostgreSQL fixture passed 27 private read cases, 14 publication cases, guest checks, investor write denial and rollback cleanup. Project guidance applied separately at `dced87e`. The ten files match `9d61dbc` and 20 relative links resolved.

At `6fce722`, the backend suite passed 79 tests. Strict TypeScript 5.9.3 with Node types 24.19.5 passed for all modules and tests. An isolated copy of the query, filters, data, labels and consumer test matching storefront `6472ce5` with the portable patch passed 19 tests. All 19 visible details and 38 bilingual filtered searches matched. Three hidden details and six searches for hidden names returned nothing.

Repeat on the integrated storefront checkout with Node 24. The checks below directly exercise the same projection and query used by both consumers.

```powershell
node --test tests/catalog.test.ts tests/catalog-projection.test.ts tests/public-catalog.test.ts
@'
import assert from "node:assert/strict";
import { entries } from "./lib/data.ts";
import { queryCatalog } from "./lib/public-catalog.ts";
const get = params => queryCatalog(entries, new URLSearchParams(params));
assert.equal(entries.length, 22);
assert.equal(get({}).count, 19);
for (const p of entries) {
  const visible = p.activeStore && p.published;
  assert.equal(get({ product: p.slug }).count, visible ? 1 : 0);
  for (const q of [p.name.ar, p.name.en]) {
    if (!visible) assert.equal(get({ q }).count, 0);
    else {
      const price = String(p.priceHalalas / 100);
      const result = get({ q, category: p.category, brand: p.brand, store: p.store, min: price, max: price });
      assert.ok(result.items.some(item => item.slug === p.slug));
    }
  }
}
'@ | node --input-type=module
if ($LASTEXITCODE) { throw 'Catalog verification failed' }
```

Run these separate checks from the backend checkout root with Node 24 and the existing local database container. The SQL uses a local socket, temporary objects and an explicit rollback.

```powershell
node --test
node --test .claude/skills/track-board/scripts/build.test.js
$docker = Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin\docker.exe'
if ((& $docker context inspect desktop-linux --format '{{.Endpoints.docker.Host}}') -ne 'npipe:////./pipe/dockerDesktopLinuxEngine') {throw 'Local engine required'}
Get-Content -Raw -LiteralPath .\tests\merchant-policy.sql | & $docker --context desktop-linux exec -i souqak-local-database-1 psql -X -w -h /var/run/postgresql -U souqak_local -d souqak_dev -v ON_ERROR_STOP=1 -f -
if ($LASTEXITCODE) {throw 'SQL policy test failed'}
```

These checks exercise in-process authorization and temporary query predicates. Persistent constraints, row-level security, real authentication, file delivery and deployment remain untested. No permissions or accounts changed. Frontend and Quality own integrated build, HTTP and screen checks following [the UI guide](../docs/UI-SKILLS.md).
