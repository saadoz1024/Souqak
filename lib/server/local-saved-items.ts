import { localReviewRequest } from "./local-inventory-enabled.ts";
import { createShopperBasketReader } from "./shopper-basket-reader.ts";

type ShopperReaderBindings = Parameters<typeof createShopperBasketReader>;
type LocalSavedItemsBinding = Readonly<{
  enabled?: boolean;
  origin: string;
  auth: ShopperReaderBindings[0];
  permits: ShopperReaderBindings[1];
  poolForAccount: ShopperReaderBindings[2];
}>;

// Compose with the existing synthetic shopper authority on the server.
export function createLocalSavedItemsReader(binding: LocalSavedItemsBinding) {
  const readBasket = createShopperBasketReader(binding.auth, binding.permits, binding.poolForAccount);

  return async (headers: Pick<Headers, "get">, session: string | null | undefined) => {
    if (binding.enabled !== true || !localReviewRequest(headers, binding.origin)) return null;
    if (!session) throw Error("Denied");

    const { items } = await readBasket(session);
    return items.filter(item => item.saved).map(({ slug, selection, priceHalalas }) => ({
      slug, selection, priceHalalas,
    }));
  };
}
