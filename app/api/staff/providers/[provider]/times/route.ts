import { staffProviderTimes } from "../../../../../../lib/server/providers.ts";
import { app } from "../../../../../../lib/server/request.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ provider: string }> };

export async function GET(request: Request, { params }: Context) {
  return staffProviderTimes(await app(), request, (await params).provider);
}

export async function POST(request: Request, { params }: Context) {
  return staffProviderTimes(await app(), request, (await params).provider);
}
