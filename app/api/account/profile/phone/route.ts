import { createPhoneCodes } from "../../../../../lib/server/profile.ts";
import { app } from "../../../../../lib/server/request.ts";
import { refuse } from "../../../../../lib/server/route.ts";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const open = await app();
  if (!open) return refuse(404, "missing");
  // No company for text messages is connected, so asking for a code answers "unavailable". Better than
  // a code that never arrives. The mailbox of piece 2 can take this place on a developer's own computer.
  return createPhoneCodes(headers => open.who.person(headers), open.origin, null)(request);
}
