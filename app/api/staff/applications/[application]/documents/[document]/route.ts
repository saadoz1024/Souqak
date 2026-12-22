import { app } from "../../../../../../../lib/server/request.ts";
import { staffApplications } from "../../../../../../../lib/server/staff.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ application: string; document: string }> };

export async function GET(request: Request, { params }: Context) {
  const { application, document } = await params;
  return staffApplications(await app(), request, application, document);
}
