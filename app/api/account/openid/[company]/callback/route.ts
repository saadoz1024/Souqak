import { accountRoute } from "../../../../../../lib/server/account.ts";
import { openId } from "../../../../../../lib/server/openid.ts";
import { app } from "../../../../../../lib/server/request.ts";
import { failed, refuse } from "../../../../../../lib/server/route.ts";

export const runtime = "nodejs";

type Place = { params: Promise<{ company: string }> };

export async function GET(request: Request, { params }: Place) {
  const { company } = await params;
  return accountRoute("GET", (parts, sent) => openId().callback(parts, sent, company))(request);
}

// Apple's own page sends this one, so the check for our origin in accountRoute would refuse it.
export async function POST(request: Request, { params }: Place) {
  try {
    const running = await app();
    return running ? await openId().forward(running, request, (await params).company) : refuse(404, "missing");
  } catch (error) {
    return failed(error);
  }
}
