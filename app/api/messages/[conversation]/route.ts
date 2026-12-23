import { createMessages } from "../../../../lib/server/messages.ts";
import { app } from "../../../../lib/server/request.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ conversation: string }> };

async function conversation(request: Request, { params }: Context) {
  const ready = await app();
  if (!ready) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createMessages(ready.who, ready.origin)(request, (await params).conversation);
}

export { conversation as GET, conversation as POST, conversation as PATCH };
