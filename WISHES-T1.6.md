# T1.6 Delivery: wishes for existing files

Points 1 to 4 were applied together in a scratch copy of this branch: `npm run typecheck` and both delivery tests pass there. Until point 1 is in, `SOUQAK_DELIVERY=test` gives the plain simulated company and the notice address answers 404.

## Before anything else: the draft migration

`db/migrations/DRAFT-delivery.sql` must get its number, its header line "DRAFT: ..." removed, and its place and digest in `db/pilot/migrations.json`. It goes after `2026-12-25-fulfilment.sql`. Until then the pilot list check (`node tools/test-db.mjs migrations`) will refuse the branch, because the file is not in the list. The embedded test databases already apply it: they read every `.sql` file, and `D` sorts after `2`.

It replaces `souqak.parcels_view` (only `deliveredAt` is new). If another branch replaces it too, join the two bodies.

## Exact changes

### 1. `lib/server/integrations.ts`, section "Delivery (T1.6)"
`ShippingCompany` can stay in the contract: `DeliveryCompany` is that type plus `readNotice`, and the notice address looks whether `readNotice` is there. Replace the section with:
```ts
// Delivery (T1.6). A real company is one more entry.
import { testDeliveryCompany, type DeliveryTestSettings } from "./delivery.ts";
const delivery: Companies<ShippingCompany> = {
  test: { needs: { noticeSecret: "SOUQAK_DELIVERY_NOTICE_SECRET" }, make: testDeliveryCompany,
  } satisfies Block<ShippingCompany, DeliveryTestSettings>,
};
```
Then `SOUQAK_DELIVERY=test` without the secret stops the start, as every half-filled block does. The secret needs at least 32 characters. The two files import each other. That works in both orders (tried).

### 2. `tests/integrations.test.ts:142`
```ts
  assert.deepEqual(readIntegrations({ SOUQAK_DELIVERY: "test", SOUQAK_DELIVERY_NOTICE_SECRET: "invented".repeat(4) }).states,
    { ...off, delivery: "test" });
```

### 3. `lib/server/shipping.ts`: "delivered" shows when the company says so
```ts
/** deliveredAt: when the company said so. Null while it has not. */
export type ParcelTimes = Readonly<{ madeAt: string; shippedAt: string | null; deliveredAt: string | null }>;
```
and in `steps`:
```ts
  steps: ({ madeAt, shippedAt, deliveredAt }: ParcelTimes, receivedAt: string | null): Step[] => [
    { step: "label_created", at: madeAt },
    ...(shippedAt ? [{ step: "handed_over", at: shippedAt } as const] : []),
    ...(shippedAt && (deliveredAt ?? receivedAt) ? [{ step: "delivered", at: (deliveredAt ?? receivedAt)! } as const] : []),
  ],
```

### 4. `lib/server/fulfilment.ts`, type `Parcel`, after `shippedAt`
```ts
  deliveredAt: string | null;
```

### 5. `lib/server/request.ts`: one set of integrations for the whole app
The notice address calls `readIntegrations(process.env)` once for itself, which also builds the adapters of mail, storage and the others. A shared accessor is better, for example:
```ts
const sharedIntegrations = globalThis as typeof globalThis & { souqakIntegrations?: Integrations };
export const integrations = () => sharedIntegrations.souqakIntegrations ??= readIntegrations(process.env);
```

### 6. `lib/server/route.ts`: one reader for raw bodies
`stop()` refuses every POST without an `Origin`, and `readJson()` gives the parsed body only. Neither fits a company's notice, so `delivery.ts` has its own `readRaw(request, limit)`. The payment notice needs the same one: keep one copy in `route.ts` and export it. `serve()` of `service.ts` does not fit either, because it wants a signed-in person. `ask()`, `refuse()`, `send()` and `failed()` are used as they are.

### 7. `tools/test-db.mjs`
Nothing. `tests/delivery.mjs` is found by rule, as an embedded test.

## What a real company will still need
- **Booking.** `ShippingCompany.number()` answers at once and calls nobody, and `changeSellerOrder` (`fulfilment.ts`) calls it before the parcel is saved. A real company needs a call that waits, a key so that a double click books once, and a way to cancel a booking whose parcel was not saved.
- **The number.** `souqak.parcels` allows only `SIM-` numbers, and no parcel says which company has it. A real company needs a wider check and a column `company`. `apply_delivery_notice` gives `SIM-` numbers to the company `test` alone, so a real company cannot move a simulated parcel.
- **The screens.** `fulfilment.ts` always answers `simulated: true` and uses `simulatedShippingCompany` as its default. Its routes must pass the configured company.

## Decisions for the owner
- **Does "delivered" complete the order?** Now it does not. It marks the parcel. Only the buyer's "order received" completes the order, because that starts the days for a return and releases the store's money. An automatic completion some days after delivery would be a new rule.
- **Failed attempts and parcels that go back** are kept as `other` and move nothing. Nobody is told about them.

## After the join (my own later edits)
1. In `delivery.mjs`, after `["shipped", null]`, once point 3 is in:
   `assert.deepEqual(part.parcels[0].steps.map(step => step.step), ["label_created", "handed_over", "delivered"]);`
2. Use the shared `integrations()` in the notice address (point 5) and the shared `readRaw` (point 6).
3. Name the migration in the header of `delivery.ts`.
4. Two real connections with the same event at the same moment: a `-native` test. The embedded database has one connection.
5. `souqak.delivery_events` only grows. Give it a clean-up with the other tidy jobs.
6. The address has no limit on tries. A wrong signature costs one HMAC over at most 64 KB and never reaches the database. A limit belongs in the proxy.

## Since the review

`SOUQAK_DELIVERY=test` needs a `SOUQAK_ORIGIN` on this computer. `make: testDeliveryCompany` already hands it over.
