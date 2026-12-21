import type { SessionResolver } from "./auth.ts";
import type { createShopperBasket } from "./shopper-basket.ts";

type Basket = ReturnType<typeof createShopperBasket>;
type Merge = Extract<Parameters<Basket["write"]>[2], { type: "merge" }>;
type Choice = Parameters<Basket["select"]>[1];
type Selection = Awaited<ReturnType<Basket["select"]>>;
type Action = "import" | "reselect";

export function createBasketImportRecovery(
  basket: Basket,
  auth: SessionResolver,
  accountId: string,
  draft: Merge,
  offer: { slug: Choice; selection: Selection },
) {
  let state: "ready" | "unavailable" | "imported" = "ready";
  let writing = false;

  function check(session: string) {
    if (auth.resolve(session)?.accountId !== accountId) throw Error("Denied");
  }

  async function read(session: string) {
    check(session);
    const saved = await basket.read(session);
    check(session);
    return { state, items: saved.items };
  }

  async function submit(session: string, action: Action) {
    check(session);
    if (writing || (action === "import" ? state !== "ready" : state !== "unavailable")) return;
    writing = true;
    try {
      const { revision } = await basket.read(session);
      let input = draft;
      if (action === "reselect") {
        const selection = await basket.select(session, offer.slug);
        if (selection.productId !== offer.selection.productId ||
          selection.merchantId !== offer.selection.merchantId) throw Error("Unavailable");
        // The fixture draft has one recovery line. Keep the earlier line and the
        // original merge ID so a failed write or repeated submission cannot duplicate it.
        const [first, recovery] = draft.items;
        input = { ...draft, items: [first, { ...recovery, slug: offer.slug, selection }] };
      }
      await basket.write(session, revision, input);
      state = "imported";
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      if (error.message === "Consumed") state = "imported";
      else if (["Unavailable", "Conflict", "Reselect"].includes(error.message)) state = "unavailable";
      else throw error;
    } finally {
      writing = false;
    }
  }

  return { read, submit };
}
