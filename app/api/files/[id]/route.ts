import { fileServices } from "../../../../lib/server/file-store.ts";
import { createFiles } from "../../../../lib/server/files.ts";
import { app } from "../../../../lib/server/request.ts";

export const runtime = "nodejs";

async function file(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const parts = await app();
  if (!parts) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return createFiles(parts, fileServices()).file(request, (await params).id);
}

export { file as GET, file as PUT, file as DELETE };
