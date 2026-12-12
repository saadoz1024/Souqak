# Backend reference implementation plan

> Use Superpowers executing-plans for local integration and TDD for behavior changes.

**Goal** — Prove the guest visibility rule and a proposed merchant boundary on synthetic records.

**Architecture** — Keep the Web Request handler independent of the UI. Resolve private ownership from server records and authorize the selected membership. Exercise equivalent SQL predicates in a temporary transaction.

**Tech stack** — Node 24, TypeScript, node:test and PostgreSQL 17.

**Spec** — [Backend handoff](../../../handoffs/backend.md) and the owner's 2026-12-12 guest decision.

## Global constraints

Synthetic local tests only. No listener, accounts, service changes, permanent objects, uploads or board edits. Use the existing officer worktrees and integrate code and tests by path.

## Review focus

Check hidden-only search counts, same-user membership in a second merchant, mismatched file parents, private fields in projections and publication failures that might mutate a draft.

### Task 1: Catalog baseline

- [x] Bring in only the API officer's existing `lib/catalog.ts` and `tests/catalog.test.ts` from `3dc3454`.
- [x] Run `node --test tests/catalog.test.ts` and verify projection and bilingual search pass before committing.

### Task 2: Private operations

- [x] Exercise `execute(data, session, input)` in `tests/merchant.test.ts`. Expect null on denial, a scoped result on success and no unauthorized mutation.
- [x] Observe failed assertions on missing allowed behavior. Integrate the officer-tested membership and storage modules and implement `lib/merchant.ts`. Test exact grants, tenant selection, aggregate-only metrics and parent checks.
- [x] Run `node --test tests/merchant.test.ts` and commit on green.

### Task 3: Guest and database checks

- [x] Integrate the tested catalog handler and SQL fixture. Check visible counts and detail before and after publishing with `node --test`. Verify rollback and SQL failure propagation.
- [x] Run the complete project checks and record exact commands and limits in the handoff. Send Quality the candidate commit.
