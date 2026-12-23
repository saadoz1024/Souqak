import { app } from "../../../../lib/server/request.ts";
import { serve } from "../../../../lib/server/service.ts";
import { applyAgain } from "../../../../lib/server/vendor-documents.ts";

export const runtime = "nodejs";

/** POST {}: a new application after a refusal, with the same details. */
export async function POST(request: Request) {
  return serve(await app(), request, found => found.who.person(request.headers), { POST: { run: applyAgain } });
}
