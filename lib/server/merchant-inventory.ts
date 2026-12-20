import type { createInventory } from "./inventory.ts";

type Selection = Readonly<{
  session: string;
  generation: string;
  instance: string;
  productId: string;
  productName: Readonly<{ ar: string; en: string }>;
}>;

const headers = { "Cache-Control": "no-store" };
const instanceHeader = "X-Session-Instance";

export function configuredMerchantInventory() {
  return (globalThis as typeof globalThis & {
    readonly souqakMerchantInventory?: ReturnType<typeof createMerchantInventory>;
  }).souqakMerchantInventory;
}

async function readAdjustment(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(256);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > bytes.length) {
        void reader.cancel().catch(() => {});
        return null;
      }
      bytes.set(value, length);
      length += value.length;
    }
    const input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length)));
    if (!input || typeof input !== "object" || Object.keys(input).length !== 2 ||
        !Object.hasOwn(input, "expectedRevision") || !Object.hasOwn(input, "onHand") ||
        typeof input.onHand !== "number") return null;
    return { expectedRevision: input.expectedRevision as unknown, onHand: input.onHand as number };
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

/** Resolve the live merchant session and its server-selected product. The
 * instance must change with the session or selection, including the product.
 * Configure origin from the launcher. Never derive it from a request header. */
export function createMerchantInventory(
  inventory: ReturnType<typeof createInventory>,
  resolve: (headers: Headers) => Selection | null | Promise<Selection | null>,
  origin: string,
) {
  const { host } = new URL(origin);
  return async function merchantInventory(request: Request): Promise<Response> {
    const failure = (status: number) => new Response(null, { status, headers });
    const write = request.method === "POST";
    if (!write && request.method !== "GET")
      return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, POST" } });

    const suppliedOrigin = request.headers.get("origin");
    if (request.headers.get("host") !== host ||
        ((write || suppliedOrigin !== null) && suppliedOrigin !== origin)) return failure(403);

    let working = false;
    try {
      const selected = await resolve(request.headers);
      const suppliedInstance = request.headers.get(instanceHeader);
      if (!selected || ((write || suppliedInstance !== null) && suppliedInstance !== selected.instance))
        return failure(403);
      if (new URL(request.url).search) return failure(400);

      const { session, generation, instance, productId } = selected;
      const productName = { ar: selected.productName.ar, en: selected.productName.en };
      if (!write) {
        working = true;
        const stock = await inventory.read(session, generation, productId);
        return Response.json({ productName, ...stock }, {
          headers: { ...headers, [instanceHeader]: instance },
        });
      }

      if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
        return failure(415);
      const adjustment = await readAdjustment(request);
      if (!adjustment) return failure(400);
      const current = await resolve(request.headers);
      if (current?.session !== session || current.generation !== generation ||
          current.instance !== instance || current.productId !== productId) return failure(403);

      const { expectedRevision, onHand } = adjustment;
      working = true;
      const revision = await inventory.adjust(session, generation, productId, expectedRevision, onHand);
      return Response.json({ productName, onHand, revision }, { headers });
    } catch (error) {
      if (working && error instanceof Error) {
        switch (error.message) {
          case "Invalid": return failure(400);
          case "Denied": return failure(403);
          case "Unavailable": return failure(404);
          case "Stale": return failure(409);
        }
      }
      return failure(503);
    }
  };
}
