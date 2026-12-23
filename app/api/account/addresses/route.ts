import { createAddressBook } from "../../../../lib/server/addresses.ts";
import { app } from "../../../../lib/server/request.ts";
import { refuse } from "../../../../lib/server/route.ts";

export const runtime = "nodejs";

async function addresses(request: Request) {
  const open = await app();
  if (!open) return refuse(404, "missing");
  return createAddressBook(headers => open.who.person(headers), open.origin)(request);
}

export { addresses as GET, addresses as POST };
