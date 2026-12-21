# WEB-062 supervised Saved Items read

- Branch: `t3/web-062-supervised-reader`
- Base: `1a11270`, including the own-shopper PostgreSQL reader from the tree tested at `4fee6cd`
- Status: locally checked on the commit carrying this handoff
- Updated: 21 December 2026 (Amman)

The app-owned server reader and per-request adapter use the reviewed transfer tree
`9bd1a17b4dad7395292408fb5768d7df7c5d0a90` for `1ef4b6f`. The commit object
was unavailable locally. The native verification follows the account fixture
from `7347acf` as maintained on main and exercises the app adapter with its
trusted synthetic sessions and dedicated PostgreSQL login pools.

The supervised adapter starts disabled and requires the existing local review
request guard. The supervisor supplies the current trusted shopper session
and server-owned bindings. The existing native reader checks
`shopper.basket.own`, opens a read-only transaction, and verifies that the
database login maps to the resolved shopper. The adapter returns only saved
slugs, original product and merchant IDs, and a nullable price. A replaced
listing stays attached to the original IDs and has no current price. The
adapter reports hidden, denied, error, empty or ready per call.

Files claimed are the two `lib/server/local-saved-items*` modules, the focused
adapter unit test, the Saved Items assertions in `tests/shopper-basket-native.mjs`
and this handoff. WEB-050 owns the basket UI, `/local-cart` and shared transaction
changes. The adapter imports its existing reader API.

The storefront account route and bilingual Saved Items screen need approval
before mounting, along with a trusted request-to-session binder and
server-owned per-account pool wiring for that surface. The supervised reader
does not register a route, change grants or expose a write operation.

Run the focused replay with Node 24, pg 8.23.1, PGlite 0.3.14 and
`SOUQAK_WEB062_PG_BIN` pointing to local PostgreSQL 17.

```powershell
node --test tests/local-saved-items-mount.test.ts tests/shopper-basket-native.mjs tests/shopper-basket.mjs
npm.cmd run typecheck -- --incremental false
npm.cmd test
```

## Verification

- Native PostgreSQL 17.12 and pg 8.23.1 passed all 10 checks. The supervised
  adapter returned each shopper's own saved item after fresh sign-in,
  rejected a wrong database login and refused a signed-out session and a
  revoked grant before pool lookup. The row snapshot was unchanged. When
  the slug was reused, the adapter kept the original IDs with a null price.
  The first concurrent run timed out at `initdb`. The unchanged serial
  retry passed, removed its cluster and rebound the loopback port.
- The offline shopper suite passed 13 checks. All 327 standard tests and
  TypeScript passed. Staged whitespace and the credential and customer-data
  scan were clean.
- The browser, normal account route and hosted environments were outside the
  supervised run. This commit is awaiting independent review.

## PR #54 update on 21 December 2026

Merged `main` at `f224429` into the review branch. The merge added the
ACC-011 metadata reader, its native test and handoff. The Saved Items request
gate, shopper basket reader, permission and fixture files are identical to
`5d0227d`.

All 25 focused checks passed on the merge result. The native PostgreSQL
17.12 run removed its scratch cluster and rebound the loopback port.
TypeScript passed. GitHub verify on the updated draft is tracked by PR #54.
