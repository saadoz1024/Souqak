import { teamRoute } from "../../../../../../lib/server/vendor-team.ts";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ store: string; person: string }> }) {
  const { store, person } = await params;
  return teamRoute(request, store, person);
}
