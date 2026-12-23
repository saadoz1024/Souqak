import { createNotifications } from "../../../../lib/server/notifications.ts";
import { app } from "../../../../lib/server/request.ts";
import { refuse } from "../../../../lib/server/route.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const found = await app();
  return found ? createNotifications(found.who, found.origin)(request, "open", (await params).id)
    : refuse(404, "missing");
}
