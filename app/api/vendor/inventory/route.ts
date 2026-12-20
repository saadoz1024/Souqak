import type { createMerchantInventory } from "../../../../lib/server/merchant-inventory";

export const runtime = "nodejs";

const server = globalThis as typeof globalThis & {
  readonly souqakMerchantInventory?: ReturnType<typeof createMerchantInventory>;
};

function inventory(request: Request) {
  const handle = server.souqakMerchantInventory;
  if (!handle) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return handle(request);
}

export { inventory as GET, inventory as POST };
