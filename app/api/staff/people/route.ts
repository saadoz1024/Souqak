import { app } from "../../../../lib/server/request.ts";
import { staffPeople } from "../../../../lib/server/staff.ts";

export const runtime = "nodejs";

async function people(request: Request) {
  return staffPeople(await app(), request);
}

export { people as GET, people as POST };
