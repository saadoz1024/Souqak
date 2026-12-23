import { app } from "../../../../../../lib/server/request.ts";
import { createStoreSettings } from "../../../../../../lib/server/store-settings.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ store: string; path?: string[] }> };

async function settings(request: Request, { params }: Context) {
  const parts = await app();
  if (!parts) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const { store, path } = await params;
  return createStoreSettings(parts.who.member, parts.origin)(request, store, path);
}

export { settings as GET, settings as POST };
