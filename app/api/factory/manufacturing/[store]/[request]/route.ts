import { manufacturingRoute } from "../../../../../../lib/server/manufacturing.ts";

export const runtime = "nodejs";

const request = manufacturingRoute("factory");
export { request as GET, request as POST };
