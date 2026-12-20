import { configuredMerchantInventory } from "../../../../lib/server/merchant-inventory.ts";

export const runtime = "nodejs";

function inventory(request: Request) {
  const handle = configuredMerchantInventory();
  if (!handle) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return handle(request);
}

export { inventory as GET, inventory as POST };
