import { integrations } from "../../../../../lib/server/integrations.ts";
import { createPhoneCodes } from "../../../../../lib/server/profile.ts";
import { app } from "../../../../../lib/server/request.ts";
import { refuse } from "../../../../../lib/server/route.ts";
import { phoneCodeSms } from "../../../../../lib/server/sms.ts";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const open = await app();
  if (!open) return refuse(404, "missing");
  const { sms } = integrations();
  // Without SMS, asking for a code answers "unavailable". Better than a code that never arrives.
  return createPhoneCodes(headers => open.who.person(headers), open.origin, sms && phoneCodeSms(sms))(request);
}
