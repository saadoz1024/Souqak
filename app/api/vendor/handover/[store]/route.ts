import type { createMerchantHandover } from "../../../../../lib/server/merchant-handover";

export const runtime = "nodejs";

type Context = { params: Promise<{ store: string }> };
const server = globalThis as typeof globalThis & {
  readonly souqakMerchantHandover?: ReturnType<typeof createMerchantHandover>;
};

async function handover(request: Request, { params }: Context) {
  // The launcher must supply a trusted identity resolver and its dedicated team pool.
  const handle = server.souqakMerchantHandover;
  if (!handle) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return handle(request, (await params).store);
}

export { handover as GET, handover as POST };
