import { changeSellerOrder, closed, createFulfilmentDoor, readSellerOrder } from "../../../../../../lib/server/fulfilment.ts";
import { app } from "../../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function order(request: Request, { params }: { params: Promise<{ store: string; order: string }> }) {
  const running = await app();
  if (!running) return closed();
  const { store, order: id } = await params;
  return createFulfilmentDoor(headers => running.who.member(headers, store), running.origin)(
    request, ["GET", "POST"], (member, input, method) => method === "GET"
      ? readSellerOrder(member, "supplier", id) : changeSellerOrder(member, "supplier", id, input));
}

export { order as GET, order as POST };
