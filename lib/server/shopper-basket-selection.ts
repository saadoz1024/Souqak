import { createShopperBasketReader } from "./shopper-basket-reader.ts";

type Basket = Awaited<ReturnType<ReturnType<typeof createShopperBasketReader>>>;
type Line = Basket["items"][number];
type PurchasableLine = Line & {
  quantity: number;
  priceHalalas: number;
  selection: NonNullable<Line["selection"]>;
};
type LineTarget = Pick<PurchasableLine, "slug" | "selection">;
type Toggle = { seller: string } | { line: LineTarget };

function lineKey({ slug, selection }: LineTarget) {
  return JSON.stringify([slug, selection.productId, selection.merchantId]);
}

function purchasable(line: Line): line is PurchasableLine {
  return line.quantity !== null && line.priceHalalas !== null && line.selection !== undefined;
}

function requireSupervision() {
  if (
    process.env.SOUQAK_LOCAL_BASKET_SELECTION !== "1" ||
    process.env.RENDER !== undefined ||
    process.env.VERCEL !== undefined ||
    process.env.SOUQAK_PREVIEW_MODE !== undefined ||
    Object.hasOwn(globalThis, "souqakGatedOrigin")
  ) throw Error("Disabled");
}

// Server-only composition for a supervised run with trusted identity and pools.
// Each opened view owns its selection for the lifetime of that view.
export function createShopperBasketSelection(
  ...[auth, permits, poolForAccount]: Parameters<typeof createShopperBasketReader>
) {
  return (session: string) => {
    requireSupervision();
    const account = auth.resolve(session)?.accountId;
    if (!account) throw Error("Denied");
    const read = createShopperBasketReader({
      resolve(candidate) {
        requireSupervision();
        const identity = auth.resolve(candidate);
        return identity?.accountId === account ? identity : null;
      },
    }, permits, poolForAccount);
    const selected = new Set<string>();
    let pending = Promise.resolve();

    function update(action?: { revision: string; toggle: Toggle }) {
      const result = pending.then(async () => {
        let basket: Basket;
        try {
          basket = await read(session);
        } catch (error) {
          selected.clear();
          throw error;
        }

        const lines = basket.items.filter(purchasable);
        const eligible = new Set(lines.map(lineKey));
        for (const key of selected) {
          if (!eligible.has(key)) selected.delete(key);
        }

        const sellers = Map.groupBy(lines, line => line.selection.merchantId);
        if (action) {
          if (action.revision !== basket.revision) throw Error("Basket changed");
          const { toggle } = action;
          const keys = "seller" in toggle
            ? (sellers.get(toggle.seller) ?? []).map(lineKey)
            : [lineKey(toggle.line)].filter(key => eligible.has(key));
          if (keys.length === 0) throw Error("Unavailable");
          const allSelected = keys.every(key => selected.has(key));
          for (const key of keys) {
            if (allSelected) selected.delete(key);
            else selected.add(key);
          }
        }

        return {
          revision: basket.revision,
          sellers: Array.from(sellers, ([merchantId, items]) => {
            const sellerLines = items.map(line => ({ ...line, selected: selected.has(lineKey(line)) }));
            const selectedCount = sellerLines.filter(line => line.selected).length;
            return {
              merchantId,
              lines: sellerLines,
              selection: selectedCount === 0 ? "none" as const
                : selectedCount === sellerLines.length ? "all" as const : "some" as const,
            };
          }),
        };
      });
      pending = result.then(() => {}, () => {});
      return result;
    }

    return {
      read: () => update(),
      toggle: (revision: string, toggle: Toggle) => update({ revision, toggle }),
    };
  };
}
