import { accountRoute } from "../../../../../lib/server/account.ts";
import { openId } from "../../../../../lib/server/openid.ts";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ company: string }> }) {
  const { company } = await params;
  return accountRoute("POST", (parts, sent) => openId().start(parts, sent, company))(request);
}
