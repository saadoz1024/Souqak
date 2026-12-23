import { createManufacturing } from "../../../../../../lib/server/manufacturing.ts";
import { app } from "../../../../../../lib/server/request.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ store: string; request: string }> };

async function manufacturing(request: Request, { params }: Context) {
  const running = await app();
  if (!running) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { store, request: id } = await params;
  return createManufacturing("supplier", headers => running.who.member(headers, store), running.origin)(request, store, id);
}

export { manufacturing as GET, manufacturing as POST };
