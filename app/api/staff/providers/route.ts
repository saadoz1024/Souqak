import { staffProviders } from "../../../../lib/server/providers.ts";
import { app } from "../../../../lib/server/request.ts";

export const runtime = "nodejs";

export async function GET(request: Request) {
  return staffProviders(await app(), request);
}

export async function POST(request: Request) {
  return staffProviders(await app(), request);
}
