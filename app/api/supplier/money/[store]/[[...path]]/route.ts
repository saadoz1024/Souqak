import { createMoney } from "../../../../../../lib/server/ledger.ts";
import { accounts } from "../../../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function money(request: Request, { params }: { params: Promise<{ store: string; path?: string[] }> }) {
  const open = await accounts();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { store, path } = await params;
  return createMoney(open)(request, store, path);
}

export { money as GET, money as POST };
