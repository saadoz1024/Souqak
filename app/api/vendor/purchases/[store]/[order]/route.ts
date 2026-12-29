import { closed, createFulfilmentDoor, readPurchase, receivePurchase } from "../../../../../../lib/server/fulfilment.ts";
import { app } from "../../../../../../lib/server/request.ts";

export const runtime = "nodejs";

// A wholesale order, for the vendor who asked for it. POST { revision }: it arrived.
async function purchase(request: Request, { params }: { params: Promise<{ store: string; order: string }> }) {
  const running = await app();
  if (!running) return closed();
  const { store, order: id } = await params;
  return createFulfilmentDoor(headers => running.who.member(headers, store), running.origin)(
    request, ["GET", "POST"], (member, input, method) => method === "GET"
      ? readPurchase(member, id) : receivePurchase(member, id, input));
}

export { purchase as GET, purchase as POST };
