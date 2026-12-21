## N3-020-SCOPE backend candidate

- Assigned 2026-12-21. API owns `lib/dashboard-server.ts`, `lib/dashboard-policy.ts`, `lib/demo-policy.ts` and `tests/demo-discovery-boundary.test.ts` in `verify/n3-supplier-factory-scope`. Base `d9824e7034730c884f7369cd9a9db003b1526f7c`. No database source ownership.
- Frontend owns request correlation and UI invalidation. Supplier owns archive recovery. Review and paired client integration remain pending.

- The dashboard handler resolves the credential after parsing, then requires the confirmed X-Session-Instance for the factory directory action before applying the existing selected membership and listing policy. The correlation rotates when the server observes a changed selected principal or membership. The current demo has no production selector, so same-credential merchant switching was modeled with a server-owned fixture.
- Node 24.10.0 passed all 327 in-process tests. TypeScript and whitespace checks passed. The route checks cover cross-cookie and same-cookie scope changes, absent and stale correlation, action-only JSON, listed rows, policy denial and no-store responses.
- Existing installed dependencies were shared temporarily through a candidate-local junction and the junction was removed. Live runtime, browser, build and paired client behavior remain unverified.
