import { app } from "../../../../lib/server/request.ts";
import { staffApplications } from "../../../../lib/server/staff.ts";

export const runtime = "nodejs";

export async function GET(request: Request) {
  return staffApplications(await app(), request);
}
