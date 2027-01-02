import { closed, exportSupplyOrders, supplyOrdersCsv } from "../../../../../../lib/server/fulfilment.ts";
import { app } from "../../../../../../lib/server/request.ts";
import { failed, readJson, refuse, send, stop } from "../../../../../../lib/server/route.ts";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ store: string }> }) {
  try {
    const running = await app();
    if (!running) return closed();
    const stopped = stop(request, running.origin, ["POST"]);
    if (stopped) return stopped;

    const { store } = await params;
    const before = await running.who.member(request.headers, store);
    if (!before) return refuse(401, "signed_out");
    const input = await readJson(request);
    if (input instanceof Response) return input;
    const current = await running.who.member(request.headers, store);
    if (current?.accountId !== before.accountId) return refuse(401, "signed_out");

    const exported = await exportSupplyOrders(current, input);
    if (!exported.ok) return send(exported);
    if (exported.value.tooMany) return refuse(422, "narrow_filters");
    return new Response(supplyOrdersCsv(exported.value), {
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="supplier-orders.csv"',
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return failed(error);
  }
}
