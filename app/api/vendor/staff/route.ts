import { vendorStaffReview } from "../../../../lib/server/vendor-staff-review.ts";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const staff = vendorStaffReview();
  if (!staff) return new Response(null, { status: 404, headers });
  try {
    const review = await staff.read(request.headers, new URL(request.url).searchParams.get("store") ?? "");
    return review ? Response.json(review, { headers }) : new Response(null, { status: 403, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}

export async function POST(request: Request) {
  const staff = vendorStaffReview();
  if (!staff) return new Response(null, { status: 404, headers });
  try {
    const status = await staff.write(request, new URL(request.url).searchParams.get("store") ?? "");
    return new Response(null, { status, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
