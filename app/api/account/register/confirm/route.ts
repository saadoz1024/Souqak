import { accountRoute } from "../../../../../lib/server/account.ts";
import { confirmRegistration } from "../../../../../lib/server/registration.ts";

export const runtime = "nodejs";
export const POST = accountRoute("POST", confirmRegistration);
