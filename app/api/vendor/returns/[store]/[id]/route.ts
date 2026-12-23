import { closed, createFulfilmentDoor } from "../../../../../../lib/server/fulfilment.ts";
import { app } from "../../../../../../lib/server/request.ts";
import { changeStoreReturn, readStoreReturn } from "../../../../../../lib/server/returns.ts";

export const runtime = "nodejs";

async function one(request: Request, { params }: { params: Promise<{ store: string; id: string }> }) {
  const running = await app();
  if (!running) return closed();
  const { store, id } = await params;
  return createFulfilmentDoor(headers => running.who.member(headers, store), running.origin)(
    request, ["GET", "POST"], (member, input, method) => method === "GET"
      ? readStoreReturn(member, id) : changeStoreReturn(member, id, input));
}

export { one as GET, one as POST };
