import { closed, createFulfilmentDoor } from "../../../../../../lib/server/fulfilment.ts";
import { app } from "../../../../../../lib/server/request.ts";
import { readOrderReturns, requestReturn } from "../../../../../../lib/server/returns.ts";

export const runtime = "nodejs";

async function returns(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const running = await app();
  if (!running) return closed();
  const { id } = await params;
  return createFulfilmentDoor(headers => running.who.person(headers), running.origin)(
    request, ["GET", "POST"], (person, input, method) => method === "GET"
      ? readOrderReturns(person, id) : requestReturn(person, id, input));
}

export { returns as GET, returns as POST };
