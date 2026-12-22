import { manufacturingRoute } from "../../../../../lib/server/manufacturing.ts";

export const runtime = "nodejs";

const requests = manufacturingRoute("factory");
export { requests as GET };
