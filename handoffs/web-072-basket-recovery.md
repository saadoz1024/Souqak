# WEB-072 shopper basket conflict recovery

The branch starts from `f224429` and includes the native PostgreSQL behavior from
PR #41. The recovery is available only in the default-off loopback fixture,
because the main app has no approved request-to-shopper binder for this workflow.

## Run locally

Use Node 24.10 or newer and a running local Docker daemon. The fixture starts its
own disposable PostgreSQL 17 container with a loopback port, temporary storage
and separate account login roles. It uses a distinct synthetic session per
shopper and loads the normal migrations. Stop with Ctrl+C to remove its container.

```sh
npm ci
npm install --no-save --package-lock=false pg@8.23.1
docker pull postgres:17
SOUQAK_WEB072_LOOPBACK=1 node tools/local-basket-import.mjs
```

Open [English](http://127.0.0.1:4374/en) or [Arabic](http://127.0.0.1:4374/ar).
Continue as shopper A, open **Replaced listing** or **Unpublished listing**, then
choose **Import items**. The account basket keeps its earlier rows while the
original item is unavailable. Choose the displayed eligible listing to complete
the import. Refresh or repeat submission to see the single result. Shopper B
cannot access either import, including by direct URL.

## Verification

- The existing native basket harness checks service authorization, scoped reads,
  rollback and both real catalog changes. Ran it on PostgreSQL 17.12 in a
  disposable Docker container after macOS `initdb` could not allocate shared
  memory. All 9 checks passed with Node 24 and pg 8.23.1.
- `node --test tests/basket-import-loopback.mjs` runs against a fresh launcher on
  port 4374. It consumes the two sample imports. It checks startup guards, denied
  access, both catalog changes, unchanged rows, early reselection, repeat
  submission and session replacement. Both checks passed.
- Headless Chrome passed Arabic and English at 390 × 844 and 1366 × 900.
  Checked denied access, keyboard reselection and visible focus, touch target
  height, overflow, rollback and the imported state on refresh. Captured the
  unavailable and imported states in each language and size.
- TypeScript, the production build, 337 unit checks, 4 tracker checks and 34
  integration checks passed. The staged change was scanned for credentials
  and customer data. Scan clean.
- The import route and recovery state are isolated from the shared Basket
  component and WEB-050. The guest website, native database permissions and
  production routes have no changes. Hosted use and production provisioning are
  outside this review.
