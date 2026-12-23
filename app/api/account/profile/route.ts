import { createProfile } from "../../../../lib/server/profile.ts";
import { app } from "../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function profile(request: Request) {
  const open = await app();
  if (!open) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createProfile(headers => open.who.person(headers), open.origin)(request);
}

export { profile as GET, profile as POST };
