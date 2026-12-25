import { accountRoute } from "../../../../../lib/server/account.ts";
import { openId } from "../../../../../lib/server/openid.ts";

export const runtime = "nodejs";
export const GET = accountRoute("GET", (parts, request) => openId().links(parts, request));
export const POST = accountRoute("POST", (parts, request) => openId().unlink(parts, request));
