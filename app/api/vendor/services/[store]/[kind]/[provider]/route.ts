import { app } from "../../../../../../../lib/server/request.ts";
import { services } from "../../../../../../../lib/server/services.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ store: string; kind: string; provider: string }> }) {
  const { store, kind, provider } = await params;
  return services(await app(), request, store, kind, provider);
}
