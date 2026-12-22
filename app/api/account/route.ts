import { accountRoute, whoAmI } from "../../../lib/server/account.ts";

export const runtime = "nodejs";
export const GET = accountRoute("GET", whoAmI);
