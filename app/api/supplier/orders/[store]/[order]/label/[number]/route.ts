import { sendParcelLabel } from "../../../../../../../../lib/server/parcel-label.ts";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ store: string; order: string; number: string }> }) {
  return sendParcelLabel(request, "supplier", await params);
}
