import { closed, createFulfilmentDoor } from "../../../../../../lib/server/fulfilment.ts";
import { app } from "../../../../../../lib/server/request.ts";
import { cancelOrder } from "../../../../../../lib/server/returns.ts";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const running = await app();
  if (!running) return closed();
  const { id } = await params;
  return createFulfilmentDoor(headers => running.who.person(headers), running.origin)(
    request, ["POST"], (person, input) => cancelOrder(person, id, input));
}
