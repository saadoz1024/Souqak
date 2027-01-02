import { changeSellerOrder, closed, createFulfilmentDoor, readSellerOrder } from "../../../../../../lib/server/fulfilment.ts";
import { app } from "../../../../../../lib/server/request.ts";
import { permits } from "../../../../../../lib/membership.ts";

export const runtime = "nodejs";

async function order(request: Request, { params }: { params: Promise<{ store: string; order: string }> }) {
  const running = await app();
  if (!running) return closed();
  const { store, order: id } = await params;
  return createFulfilmentDoor(headers => running.who.member(headers, store), running.origin)(
    request, ["GET", "POST"], async (member, input, method) => {
      if (method === "GET") return readSellerOrder(member, "supplier", id);
      const { accountId, merchantId, memberships } = member;
      if (!permits({ userId: accountId, merchantId }, memberships, "supplier.order.read", merchantId)) {
        return { ok: false, code: "denied" };
      }
      return changeSellerOrder(member, "supplier", id, input);
    });
}

export { order as GET, order as POST };
