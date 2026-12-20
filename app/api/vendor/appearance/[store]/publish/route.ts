import { publishMerchantAppearance } from "../../../../../../lib/server/merchant-appearance";

export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ store: string }> }) {
  return publishMerchantAppearance(request, (await params).store);
}
