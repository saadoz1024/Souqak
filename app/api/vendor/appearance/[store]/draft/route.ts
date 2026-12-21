import { merchantAppearance } from "../../../../../../lib/server/merchant-appearance";

export const runtime = "nodejs";
type Context = { params: Promise<{ store: string }> };

async function draft(request: Request, { params }: Context) {
  return merchantAppearance(request, (await params).store);
}

export { draft as GET, draft as POST };
