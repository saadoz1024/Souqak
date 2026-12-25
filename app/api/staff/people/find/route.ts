import { app } from "../../../../../lib/server/request.ts";
import { staffSearch } from "../../../../../lib/server/staff.ts";

export const runtime = "nodejs";

export async function POST(request: Request) {
  return staffSearch(await app(), request);
}
