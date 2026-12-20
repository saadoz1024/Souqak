# Merchant appearance publishing

VEN-079 is on `backend/merchant-appearance-publish`, stacked on VEN-039
at `8b566a8`. API owns the loopback publish route, additive pilot
migration, and PostgreSQL and HTTP verification.

## Contract

`POST /api/vendor/appearance/{store}/publish` accepts `{"revision": 1}`
with the launcher's trusted bearer session and exact loopback Origin.
It requires `SOUQAK_LOCAL_APPEARANCE_PUBLISH=1` and a scoped transactional
binding. The pilot starts with no publish grants and no review records.

The pilot's trusted fixture operator records an exact saved layout and
revision in `appearance_private.reviewed_drafts` and separately provisions
the account, merchant and membership version in `publish_entitlements`.
The guarded SQL function checks both against the current merchant and
team membership. It copies the reviewed revision into private
`published_versions`. Success returns the published revision. Repeating
the same current, reviewed revision returns the same receipt and keeps
one row. A stale or unreviewed revision returns 409. Preview leaves
published versions untouched.

The route and tables serve the synthetic pilot only. Review marking uses
test fixtures. The existing storefront and merchant screens do not read
these tables.

## Replay

Run `npm.cmd run build`. Set `SOUQAK_PILOT_PG_BIN` to the local PostgreSQL
17 binary directory and `SOUQAK_APPEARANCE_PG_DEPS` to the directory
containing the local Node `pg` installation. Run
`node --test tests/merchant-appearance-smoke.mjs` for the production
loopback API and `node --test tests/merchant-pilot-db.mjs` for upgrades.

## Verification

The production build, all 324 application tests, and the PostgreSQL 17.12
bootstrap and upgrade suite passed. The upgrade preserved the existing
pilot draft, team and stock records. The production HTTP smoke passed
against two PostgreSQL 17.12 stores. It covered default closure, separate
publish permission, store isolation, stale and unreviewed revisions,
session expiry while the database write was blocked, grant revocation,
an injected database error, concurrent repeats, and persisted versions
after restarting the application and PostgreSQL.

The Windows host took longer than the fixture's original PostgreSQL
initialization limit. The successful rerun used a smaller disposable
cluster with more startup time. Secret and customer-data scan clean.
Browser and hosted checks are outside this server slice.
