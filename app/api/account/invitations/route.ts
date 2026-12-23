import { invitationsRoute } from "../../../../lib/server/vendor-team.ts";

export const runtime = "nodejs";

async function invitations(request: Request) {
  return invitationsRoute(request);
}

export { invitations as GET, invitations as POST };
