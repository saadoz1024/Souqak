import { createQuotes } from "../../../../../../lib/server/quotes.ts";
import { app } from "../../../../../../lib/server/request.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ store: string; quote: string }> };

async function handle(request: Request, { params }: Context) {
  const running = await app();
  if (!running) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { store, quote } = await params;
  return createQuotes(headers => running.who.member(headers, store), running.origin)
    .quote(request, "supplier", store, quote);
}

export { handle as GET, handle as POST };
