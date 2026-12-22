import { accountRoute } from "../../../../lib/server/account.ts";
import { securityPage } from "../../../../lib/server/security-http.ts";

export const runtime = "nodejs";
export const GET = accountRoute("GET", securityPage);
