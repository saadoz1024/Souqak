import type { SessionResolver } from "./auth.ts";
import { createShopperBasketReader } from "./shopper-basket-reader.ts";

type BasketReaderInputs = Parameters<typeof createShopperBasketReader>;
type ReviewOptions = {
  enabled?: boolean;
  auth: SessionResolver;
  permits: BasketReaderInputs[1];
  poolForAccount: BasketReaderInputs[2];
  selectedStore: (accountId: string) => string | undefined;
};

const unquoted = Object.freeze({ status: "unavailable", amountHalalas: null } as const);

// Enable only in the protected synthetic composition. Store selection and pool
// assignment come from trusted server authorities for the resolved account.
export function createCheckoutReview({ enabled, auth, permits, poolForAccount, selectedStore }: ReviewOptions) {
  const readBasket = createShopperBasketReader(auth, permits, poolForAccount);

  return async function review(session: string, merchantId: string, expectedRevision: string) {
    if (enabled !== true) throw Error("Unavailable");
    const principal = auth.resolve(session);
    if (!principal?.accountId) throw Error("Denied");
    const { accountId, expiresAt } = principal;

    function authorize() {
      const current = auth.resolve(session);
      if (current?.accountId !== accountId || current.expiresAt !== expiresAt
        || permits(accountId, "shopper.basket.own") !== true
        || typeof merchantId !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(merchantId)
        || selectedStore(accountId) !== merchantId) throw Error("Denied");
    }

    authorize();
    if (typeof expectedRevision !== "string" || !/^(0|[1-9][0-9]{0,18})$/.test(expectedRevision)
      || BigInt(expectedRevision) > 9223372036854775807n) throw Error("Invalid");

    let basket: Awaited<ReturnType<typeof readBasket>>;
    try {
      basket = await readBasket(session);
    } catch (error) {
      authorize();
      if (error instanceof Error && error.message === "Denied") throw error;
      throw Error("Unavailable");
    }
    authorize();
    if (basket.revision !== expectedRevision) throw Error("Stale");

    let subtotalHalalas: number | null = 0;
    const lines: {
      slug: string;
      productId: string;
      quantity: number;
      unitHalalas: number | null;
      lineHalalas: number | null;
    }[] = [];
    for (const { slug, quantity, selection, priceHalalas } of basket.items) {
      if (quantity === null || selection?.merchantId !== merchantId) continue;
      const lineHalalas = priceHalalas === null ? null : quantity * priceHalalas;
      if (lineHalalas !== null && (!Number.isSafeInteger(lineHalalas) || lineHalalas < 0)) {
        throw Error("Unavailable");
      }
      subtotalHalalas = subtotalHalalas === null || lineHalalas === null ? null : subtotalHalalas + lineHalalas;
      if (subtotalHalalas !== null && !Number.isSafeInteger(subtotalHalalas)) throw Error("Unavailable");
      lines.push({ slug, productId: selection.productId, quantity, unitHalalas: priceHalalas, lineHalalas });
    }
    if (lines.length === 0) throw Error("Unavailable");

    return {
      merchantId,
      revision: basket.revision,
      lines,
      subtotalHalalas,
      charges: { shipping: unquoted, tax: unquoted, total: unquoted },
    };
  };
}
