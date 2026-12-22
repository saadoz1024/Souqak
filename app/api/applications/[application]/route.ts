import { applications } from "../../../../lib/server/applications.ts";
import { app } from "../../../../lib/server/request.ts";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ application: string }> }) {
  return applications(await app(), request, (await params).application);
}
