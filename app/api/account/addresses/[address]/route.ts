import { createAddressBook } from "../../../../../lib/server/addresses.ts";
import { app } from "../../../../../lib/server/request.ts";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ address: string }> }) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createAddressBook(headers => open.who.person(headers), open.origin)(request, (await params).address);
}
