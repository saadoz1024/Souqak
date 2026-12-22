import { accountRoute, signIn } from "../../../../lib/server/account.ts";

export const runtime = "nodejs";
export const POST = accountRoute("POST", signIn);
