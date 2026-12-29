# Repair: the rights of the supplier directory are asked together

Updated 29 December 2026. Status: in review. Not released. No function-board ID.

**What was wrong.** `createDirectoryService` (`lib/server/directories.ts`) asked its extra `rights` one after the other. Under READ COMMITTED each statement sees its own moment. A person whose `vendor.order.read` was exchanged for `vendor.catalog.read` between the two got the directory, though they never held both. Found by Frontend during VEN-028.

**What changed.** One statement after the last snapshot asks all of them. Same rights and same answers, no policy change, no migration. `openSupplierFactories` and callers without extra rights are unchanged.

**Checked on this PC**
- `tests/supplier-directory-rights-native.mjs` on native PostgreSQL 17: 16 of 16. Its two new cases exchange the rights from a second connection, in both orders. Both fail with the code of main 93e9ad74.
- `tests/shared-connection.mjs`, `tests/directories.test.ts` and the type check pass.

**Not tested.** `tests/directories.mjs` was not run. `tests/directory-legacy.mjs` and `tests/directory-reconsent.mjs` did not run here: without other settings they look for the Mac build of PostgreSQL. No browser check, because no screen changed.

**Next step.** Independent review, reading by the Backend vice head, green checks, merge, then tell Frontend.
