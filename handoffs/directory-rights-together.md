# Repair: the rights of the supplier directory are asked together

Updated 29 December 2026. Status: merged in PR 232 (tested c9ac5ac6, main d34d25aa). Not released. No function-board ID.

**What was wrong.** `createDirectoryService` (`lib/server/directories.ts`) asked its extra `rights` one after the other. Under READ COMMITTED each statement sees its own moment. A person whose `vendor.order.read` was exchanged for `vendor.catalog.read` between the two got the directory, though they never held both. Found by Frontend during VEN-028.

**What changed.** One statement after the last snapshot asks all of them. Same rights and same answers, no policy change, no migration. `openSupplierFactories` and callers without extra rights are unchanged.

**Known limit, there before and accepted by the Backend vice head.** Only the extra rights are asked together. The directory's own right is last read with the second snapshot, one statement earlier. A person who loses it and gains a missing home right within that moment still gets the directory.

**Checked on this PC**
- `tests/supplier-directory-rights-native.mjs` on native PostgreSQL 17: 16 of 16. Its two new cases exchange the rights from a second connection, in both orders. Both fail with the code of main 93e9ad74.
- `tests/shared-connection.mjs`, `tests/directories.test.ts` and the type check pass.

**Checked on GitHub.** `tests/directories.mjs`, `tests/directory-legacy.mjs` and `tests/directory-reconsent.mjs`, which do not run on this PC, passed there on c9ac5ac6. Independent review of that commit: PASS.

**Not tested.** No browser check, because no screen changed.
