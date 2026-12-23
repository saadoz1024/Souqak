import { accountRoute } from "../../../../lib/server/account.ts";
import { requestRecovery } from "../../../../lib/server/registration.ts";

export const runtime = "nodejs";
export const POST = accountRoute("POST", requestRecovery);
