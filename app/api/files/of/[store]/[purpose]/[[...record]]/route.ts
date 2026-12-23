import { fileServices } from "../../../../../../../lib/server/file-store.ts";
import { createFiles } from "../../../../../../../lib/server/files.ts";
import { app } from "../../../../../../../lib/server/request.ts";

export const runtime = "nodejs";
type Context = { params: Promise<{ store: string; purpose: string; record?: string[] }> };

async function files(request: Request, { params }: Context) {
  const parts = await app();
  const { store, purpose, record = [] } = await params;
  if (!parts || record.length > 1) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createFiles(parts, fileServices()).box(request, store, purpose, record[0] ?? null);
}

export { files as GET, files as POST, files as PUT };
