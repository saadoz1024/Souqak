import { manufacturingRoute } from "../../../../../../lib/server/manufacturing.ts";

export const runtime = "nodejs";

const request = manufacturingRoute("supplier");
export { request as GET, request as POST };
