import { app } from "../../../../../../lib/server/request.ts";
import { failed, refuse } from "../../../../../../lib/server/route.ts";
import { createHomeNoticeMarks } from "../../../../../../lib/server/vendor-notices.ts";

export const runtime = "nodejs";

async function read(request: Request, { params }: { params: Promise<{ store: string }> }) {
  try {
    const open = await app();
    // Not 404 as elsewhere: here that says that the chosen notices are gone.
    return open ? await createHomeNoticeMarks(open.who.member, open.origin)(request, (await params).store) : refuse(503, "unavailable");
  } catch (error) {
    return failed(error);
  }
}

export { read as POST };
