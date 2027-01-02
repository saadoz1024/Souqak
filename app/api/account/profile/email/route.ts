import { accountRoute } from "../../../../../lib/server/account.ts";
import { requestContactChange } from "../../../../../lib/server/account-verification.ts";

export const runtime = "nodejs";
export const POST = accountRoute("POST", requestContactChange);
