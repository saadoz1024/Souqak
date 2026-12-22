import { manufacturingRoute } from "../../../../../lib/server/manufacturing.ts";

export const runtime = "nodejs";

const requests = manufacturingRoute("supplier");
export { requests as GET, requests as POST };
