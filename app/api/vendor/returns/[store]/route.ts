import { closed, createFulfilmentDoor } from "../../../../../lib/server/fulfilment.ts";
import { app } from "../../../../../lib/server/request.ts";
import { listStoreReturns } from "../../../../../lib/server/returns.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const running = await app();
  if (!running) return closed();
  const { store } = await params;
  return createFulfilmentDoor(headers => running.who.member(headers, store), running.origin)(
    request, ["GET"], (member, input) => listStoreReturns(member, input));
}
