import { applications } from "../../../lib/server/applications.ts";
import { app } from "../../../lib/server/request.ts";

export const runtime = "nodejs";

async function own(request: Request) {
  return applications(await app(), request);
}

export { own as GET, own as POST };
