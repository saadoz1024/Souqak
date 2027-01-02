import type { createMerchantInvitationCancellation } from "../../../../../../../lib/server/merchant-handover";

export const runtime = "nodejs";

type Context = { params: Promise<{ store: string }> };
const server = globalThis as typeof globalThis & {
  readonly souqakMerchantInvitationCancellation?: ReturnType<typeof createMerchantInvitationCancellation>;
};

export async function POST(request: Request, { params }: Context) {
  const handle = server.souqakMerchantInvitationCancellation;
  if (!handle) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return handle(request, (await params).store);
}
