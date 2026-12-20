# Merchant pilot database

Database owns `compose.merchant-pilot.yaml`, `db/pilot/`,
`tools/merchant-pilot-db.mjs`, `tools/merchant-pilot-start.mjs`, and
`tests/merchant-pilot-db.mjs` on
`database/merchant-pilot`. Backend owns identity, sessions and application
startup. The review base is `2da4fd50332d9a7f132a7b4746c772b0c28cadbf`.

## Run locally

Use Node 24 and PostgreSQL 17 client binaries. Supply
`SOUQAK_PILOT_ADMIN_PASSWORD` from a private local source before starting
Compose. Keep the original credential for a reused volume. Set
`SOUQAK_PILOT_PG_BIN` to the bin directory if `psql` is outside PATH.

```powershell
node tools/merchant-pilot-start.mjs
node tools/merchant-pilot-db.mjs --initialize
```

Use `--initialize` once on an empty, dedicated pilot database. Run
`node tools/merchant-pilot-db.mjs` for upgrades and subsequent checks.
A database without pilot history requires explicit initialization and the
runner checks for unexpected schemas, public objects, extensions and large objects before
setting up roles or grants.

The default target is `souqak_merchant_pilot` at `127.0.0.1:55433` with volume
`souqak-merchant-pilot-postgres17`. Always start with the Node command above.
It verifies the volume's Compose project and `pilot_data` labels before starting
PostgreSQL. Existing volumes with matching labels keep their data and original
credential. Startup stops on missing or mismatched labels. A legacy custom
project that used the fixed default volume name must keep its original Compose
project and volume together. To start a separate pilot, choose a fresh project
with `node tools/merchant-pilot-start.mjs -p PROJECT` and set `SOUQAK_PILOT_PORT`
to an unused port in the shell running both startup and bootstrap. Use the same
`-p` for subsequent Compose commands. For a disposable native cluster, set `SOUQAK_PILOT_PORT` to the
assigned loopback port. The CLI uses
`sq_pilot_admin`; a private `PGPASSFILE` can supply its credential for an
already initialized cluster. Stop the service with
`docker compose -f compose.merchant-pilot.yaml stop database` to retain the
volume.

The administrator provisions roles and runs the SQL as `sq_pilot_owner`, a
NOLOGIN schema owner. `sq_guest`, `sq_member`, `sq_publish`, and
`sq_shopper` are existing migration roles. Only the owner has the
`sq_publish` role grant among the managed roles. The two fictional inventory
principals inherit only `sq_member`. Each fictional team principal can read
and write only its own team's state. All four fixture principals are NOLOGIN.
The sandbox checks assume these identities in a disposable admin session.

The runner confirms the ordered LF-normalized checksums, serializes bootstrap
with a transaction-level lock, validates that history is a matching prefix,
and applies pending SQL and history together. Append new migrations to
`db/pilot/migrations.json` after the existing entries so the fixture retains
its recorded position. Running the tool again preserves team and stock
revisions. The fixture produces `pilot-cedar` and
`pilot-dune`, each with one distinct owner and stocked product. Both published
products are intentionally visible through the public catalog view.

The retained checkpoint at `b7638d5e4dae252a8aaf756d71ea396d1db4be80` supplied
the checksum manifest and transaction pattern. Current main's 14 migrations
matched the retained manifest. Its independent review covered the offline
gate, and recorded pending production HTTP checks. Its application patch and
additional draft migration are outside this pilot scope.

## Verification

Run `node --test tests/merchant-pilot-db.mjs` with Docker Compose installed and
`SOUQAK_PILOT_PG_BIN` pointing to PostgreSQL 17's server and client binaries.
The test starts its own loopback server with a disposable data directory.
Native PostgreSQL 17.12 exercised fresh bootstrap, two concurrent bootstrap
calls, the catalog and team boundaries, authorized stock adjustment,
cross-store denial, preservation of updated team and inventory state, and
rejection of changed migration history without further writes.

After rebasing onto the review base, the native PostgreSQL 17.12 test passed
again. TypeScript typecheck, 302 TypeScript tests, six preview wrapper tests,
four tracker tests and 34 embedded PostgreSQL integration tests passed. The
production build passed in a clean copy with locally installed dependencies.
Compose configuration validation passed. The Docker engine was unavailable for
a container launch, so volume persistence across Compose shutdown and restart
remains unverified. Hosted operation and application startup remain unverified.

The PR #17 follow-up passed the Compose configuration check for two projects
with distinct volumes and loopback ports, plus the existing default volume
name. Native PostgreSQL 17.12 refused implicit first-time initialization and
refused explicit initialization on an occupied database before changing
privileges. After a native stop and restart, an appended migration ran once
at position 16. It preserved the fixture at position 15 and the edited team
and stock state. The rerun and altered-history checks also passed.

The startup regression uses fake Docker calls to verify that foreign, missing,
or mismatched ownership labels prevent Compose startup. New volumes and
existing volumes with matching labels proceed. On native PostgreSQL 17.12,
a database with only an empty large object now rejects initialization. The
object and privileges are preserved, and no pilot owner or history is created.
The same run passed concurrent fresh bootstrap and the restart and upgrade
checks. The Docker Desktop Linux engine was unavailable for a container check.

## VEN-054 inventory inspection

21 December 2026. The database worktree `database/ven-054-inventory-inspection`
starts at reviewed main `f06cd26b64afef3a978608423ac6c189a904591a`.
Run `node --test tests/merchant-pilot-db.mjs` with
`SOUQAK_PILOT_PG_BIN` pointing to PostgreSQL 17. The VEN-054 subtest uses the
reviewed pilot roles and adds fixtures only to its disposable database.

Under each merchant role in read-only transactions, the subtest checks the
exact set of own catalog products and stock responses for all three published
products. It distinguishes positive stock, an uninitialized item
(`null` at revision `0`) and recorded zero stock. A draft with stock, a
missing product and products assigned to the other merchant return no stock
row. A direct catalog read of the other merchant's products returns no rows,
including after changing the merchant setting. A direct stock table read
fails with permission denied.

VEN-054 is inspection evidence. The pre-existing adjustment assertions in
the pilot suite stay separate from this subtest and from VEN-057 acceptance.

## Hosted acceptance

Obtain the recorded environment approval before provisioning. Verify the
hosted PostgreSQL version, TLS certificate validation, private networking,
credentials, persistent storage, backups and recovery on a disposable target.
Review a hosted role and enrollment plan against the actual provider's
administrative capabilities. Verify separate least-privilege team and inventory
connections, with durable account IDs mapped to database principals and team
membership versions. Inventory authorization uses the database session
identity. Verify connection reuse and transaction-local merchant scope with
the actual pool. Keep migration credentials away from the application and
use approved merchant data through a separate enrollment path. Review
migration history and schema ownership against that target before rollout.
