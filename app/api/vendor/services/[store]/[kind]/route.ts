import { app } from "../../../../../../lib/server/request.ts";
import { services } from "../../../../../../lib/server/services.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ store: string; kind: string }> }) {
  const { store, kind } = await params;
  return services(await app(), request, store, kind);
}
