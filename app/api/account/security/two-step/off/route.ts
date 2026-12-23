import { accountRoute } from "../../../../../../lib/server/account.ts";
import { endTwoStep } from "../../../../../../lib/server/security-http.ts";

export const runtime = "nodejs";
export const POST = accountRoute("POST", endTwoStep);
