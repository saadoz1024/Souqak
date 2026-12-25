import { closed, createFulfilmentDoor } from "../../../../../lib/server/fulfilment.ts";
import { listWaitingParcels } from "../../../../../lib/server/orders.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const running = await app();
  if (!running) return closed();
  const { store } = await params;
  return createFulfilmentDoor(headers => running.who.member(headers, store), running.origin)(
    request, ["GET"], (member, input) => listWaitingParcels(member, input));
}
