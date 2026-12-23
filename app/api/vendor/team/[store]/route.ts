import { teamRoute } from "../../../../../lib/server/vendor-team.ts";

export const runtime = "nodejs";

async function team(request: Request, { params }: { params: Promise<{ store: string }> }) {
  return teamRoute(request, (await params).store);
}

export { team as GET, team as POST };
