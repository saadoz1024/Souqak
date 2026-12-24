import { closed, createFulfilmentDoor } from "../../../../../../../lib/server/fulfilment.ts";
import { readyParcels } from "../../../../../../../lib/server/ready-parcels.ts";
import { app } from "../../../../../../../lib/server/request.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ store: string; product: string }> }) {
  const running = await app();
  if (!running) return closed();
  const { store, product } = await params;
  return createFulfilmentDoor(headers => running.who.member(headers, store), running.origin)(
    request, ["GET"], member => readyParcels(member, product));
}
