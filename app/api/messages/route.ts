import { createMessages } from "../../../lib/server/messages.ts";
import { app } from "../../../lib/server/request.ts";

export const runtime = "nodejs";

async function messages(request: Request) {
  const ready = await app();
  if (!ready) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createMessages(ready.who, ready.origin)(request);
}

export { messages as GET, messages as POST };
