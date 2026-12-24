import { cache } from "react";
import { headers } from "next/headers";
import { staffVisitor } from "../../../../lib/server/staff-page";

/** Once for each request, for the title and the page together. */
export const pageVisitor = cache(async () => staffVisitor(await headers()));
