import { createAddressBook } from "../../../../lib/server/addresses.ts";
import { app } from "../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function addresses(request: Request) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createAddressBook(headers => open.who.person(headers), open.origin)(request);
}

export { addresses as GET, addresses as POST };
