import { app } from "../../../../../../../lib/server/request.ts";
import { refuse } from "../../../../../../../lib/server/route.ts";
import { createWalletReferenceDownload } from "../../../../../../../lib/server/vendor-wallet.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ store: string; transaction: string }> }) {
  const running = await app();
  if (!running) return refuse(404, "missing");
  const { store, transaction } = await params;
  return createWalletReferenceDownload(headers => running.who.member(headers, store), running.origin)(request, transaction);
}
