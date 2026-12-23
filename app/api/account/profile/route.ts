import { createProfile } from "../../../../lib/server/profile.ts";
import { app } from "../../../../lib/server/request.ts";
import { refuse } from "../../../../lib/server/route.ts";

export const runtime = "nodejs";

async function profile(request: Request) {
  const open = await app();
  if (!open) return refuse(404, "missing");
  return createProfile(headers => open.who.person(headers), open.origin)(request);
}

export { profile as GET, profile as POST };
