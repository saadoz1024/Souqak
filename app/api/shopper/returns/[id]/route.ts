// GET reads one own return. POST { revision } takes it back.
import { closed, createFulfilmentDoor } from "../../../../../lib/server/fulfilment.ts";
import { app } from "../../../../../lib/server/request.ts";
import { readReturn, withdrawReturn } from "../../../../../lib/server/returns.ts";

export const runtime = "nodejs";

async function one(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const running = await app();
  if (!running) return closed();
  const { id } = await params;
  return createFulfilmentDoor(headers => running.who.person(headers), running.origin)(
    request, ["GET", "POST"], (person, input, method) => method === "GET"
      ? readReturn(person, id) : withdrawReturn(person, id, input));
}

export { one as GET, one as POST };
