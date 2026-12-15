# Local Node tests

Use Node 24.10 or newer and the project's dependencies, including development dependencies. The embedded integration suites also require the reviewed `@electric-sql/pglite` 0.3.14 package to be resolvable by Node in the checkout. The runner uses dependencies already available on disk.

From the repository root, run all three groups or pass the group names you need. Use `--list` to see the selected files without loading test dependencies.

```sh
node tools/test-local.mjs
node tools/test-local.mjs unit tracker
node tools/test-local.mjs integration
node tools/test-local.mjs --list
```

| Group | Coverage |
| --- | --- |
| `unit` | Recursively discovers `*.test.ts`, `*.test.mjs`, `*.test.js` and `*.test.cjs` under `tests/`. Includes the preview gate's synthetic loopback HTTP tests. |
| `tracker` | Runs the tracker build tests in `.claude/skills/track-board/scripts/build.test.js`. |
| `integration` | Runs `tests/inventory.mjs`, `tests/basket-price-inventory.mjs` (availability projection), `tests/shopper-basket.mjs` and `tests/stock-reservation.mjs`. These use embedded PGlite with synthetic fixtures. The shopper suite also checks database reopen in a disposable temporary directory. |

The runner exits nonzero for missing dependencies, missing suite files in the tracker or integration group, empty unit discovery, files with zero executed cases, failed cases, skips and todos. Other selected groups still run when one group fails. The embedded checks cover application and SQL contracts. Native PostgreSQL behavior, the separate persistent-catalog disk test, browser tests and production smoke checks have their own entry points.

Run the runner's own tests with `node --test tools/test-local.test.mjs`. They use disposable synthetic files and Node's built-in modules.
