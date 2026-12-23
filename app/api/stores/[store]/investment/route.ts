import { sendTakesInvestors } from "../../../../../lib/server/investor.ts";
import { app } from "../../../../../lib/server/request.ts";
import { refuse, stop } from "../../../../../lib/server/route.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ store: string }> }) {
  const open = await app();
  if (!open) return refuse(404, "missing");
  return stop(request, open.origin, ["GET"]) ?? sendTakesInvestors(open.guest, (await params).store);
}
