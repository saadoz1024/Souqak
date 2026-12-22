import { app } from "../../../../../lib/server/request.ts";
import { staffApplications } from "../../../../../lib/server/staff.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ application: string }> };

async function review(request: Request, { params }: Context) {
  return staffApplications(await app(), request, (await params).application);
}

export { review as GET, review as POST };
