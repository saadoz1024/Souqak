import { createNotifications } from "../../../../lib/server/notifications.ts";
import { app } from "../../../../lib/server/request.ts";
import { refuse } from "../../../../lib/server/route.ts";

export const runtime = "nodejs";

async function own(request: Request) {
  const found = await app();
  return found ? createNotifications(found.who, found.origin)(request, "settings") : refuse(404, "missing");
}

export { own as GET, own as POST };
