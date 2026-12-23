import { accountRoute } from "../../../../lib/server/account.ts";
import { register, registrationRules } from "../../../../lib/server/registration.ts";

export const runtime = "nodejs";
export const GET = accountRoute("GET", registrationRules);
export const POST = accountRoute("POST", register);
