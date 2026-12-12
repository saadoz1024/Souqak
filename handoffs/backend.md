# Backend coordination

- Status: active, reporting to the Head
- Owner: Backend Vice Head
- Branch and worktree: locate `coordination/vice-backend` with `git worktree list`.
- Base: `28add0e8` including main at `5f478e3`.
- Updated: 2026-12-12 19:52 Asia/Amman
- Scope: A3 and E5 reference integration in `lib/` and `tests/`, this handoff and the local test plan. No persistent tables or live services.

## Current status

Verified the owner's 2026-12-12 decision directly. Guests may browse and search published products from active stores only. The same visibility applies to detail. Drafts, private data and writes remain restricted. The Head owns project rule changes.

Use a local request handler for guest reads. A separate executable policy proposal uses trusted synthetic memberships and server-owned records. Private input can specify only action and target ID. The only mutation is publishing an owned draft in memory. The SQL checks use temporary fixtures in a rolled-back transaction. No production authorization or sign-in integration.

## Proposed public catalog contract

Use one read-only server service backed by synthetic fixtures. Grant guests and signed-in visitors `catalog.public.read` for published products in active public stores only. Apply that rule before search, filtering, category discovery and detail lookup.

| Operation | Result |
|---|---|
| `listCategories(locale)` | Distinct public categories with `slug` and localized `name` drawn from visible products |
| `listProducts({ locale, q?, category?, minHalalas?, maxHalalas? })` | Matching cards ordered by public product slug, or an empty array |
| `getProduct({ locale, slug })` | One card plus localized plain-text `description`. Return the same `NOT_FOUND` for hidden and unknown products. |

- Return only `slug`, `name`, `category` (slug and name), `priceHalalas` and `imagePath` on cards. Product slugs are globally unique and stable across languages. Use only approved local public images. Never serialize source records, internal IDs, costs, stock counts, contacts or private files.
- Require `locale` of `ar` or `en` for display. Search both language names regardless of locale. Normalize query and names to Unicode NFC, trim, lowercase and match by substring. Blank search means no text filter. Combine all filters with AND. Match category slug exactly.
- Prices and inclusive bounds are nonnegative safe integers in SAR halalas. For example, `1299` displays as SAR 12.99. Format only in the UI. Return `INVALID_INPUT` for invalid locale, malformed filters, reversed bounds or unexpected fields.

## Merchant isolation

Public reads never accept merchant scope or grant private access. For future private operations, resolve active membership from the authenticated session, check the action permission and scope every read, join and write to that merchant on the server and in PostgreSQL. Deny by default. A supplied record ID cannot establish membership.

## Next check

Review the storefront implementation against two synthetic merchants. Verify both languages find the same product, exact price boundaries include it, and category filters can yield zero results. A draft must be absent from lists and categories and indistinguishable from a missing detail. When private operations exist, verify merchant A cannot read or modify merchant B's private records.

Only the contract was reviewed locally. Service behavior and database isolation remain untested.
