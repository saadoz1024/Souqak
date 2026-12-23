// The basket as the pages get it: only pictures that exist. Server only.
import { shownPicture } from "../product-picture.ts";
import type { Result } from "./route.ts";
import type { Basket, BasketAnswer, Listing } from "./shopper-basket.ts";

const shown = <T extends { image: string | null }>(item: T): T => ({ ...item, image: item.image && shownPicture(item.image) });

export const shownBasket = (answer: BasketAnswer<Basket>): Result<Basket> =>
  answer.ok ? { ok: true, value: { ...answer.value, items: answer.value.items.map(shown) } } : answer;

export const shownListings = (answer: BasketAnswer<{ listings: Listing[] }>): Result<{ listings: Listing[] }> =>
  answer.ok ? { ok: true, value: { listings: answer.value.listings.map(shown) } } : answer;
