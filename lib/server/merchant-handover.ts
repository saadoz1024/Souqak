import { permits } from "../membership.ts";
import type { SessionResolver } from "./auth.ts";
import { createTeamRepository } from "./team-repository.ts";

const headers = { "Cache-Control": "no-store" };

async function readProof(body: ReadableStream<Uint8Array> | null) {
  if (!body) return null;
  const reader = body.getReader();
  const bytes = new Uint8Array(64);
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
    if (length !== bytes.length) return null;
    const proof = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
    return /^[a-f0-9]{64}$/.test(proof) ? proof : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

/** Mount with the trusted identity resolver and private team pool. The route supplies the store slug. */
export function createMerchantHandover(
  pool: Parameters<typeof createTeamRepository>[0],
  auth: SessionResolver,
  merchantIds: readonly string[],
  clock: () => number = Date.now,
) {
  const stores = new Map(merchantIds.map(merchantId =>
    [merchantId, createTeamRepository(pool, auth, merchantId, clock, () => false)] as const));

  return async function merchantHandover(request: Request, merchantId: string): Promise<Response> {
    if (request.method !== "GET" && request.method !== "POST")
      return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, POST" } });

    try {
      const session = request.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
      const principal = session && auth.resolve(session);
      if (!session || !principal) return new Response(null, { status: 401, headers });
      if (new URL(request.url).search) return new Response(null, { status: 400, headers });

      const store = stores.get(merchantId);
      if (!store) return new Response(null, { status: 403, headers });
      if (request.method === "POST") {
        if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "text/plain")
          return new Response(null, { status: 415, headers });
        const proof = await readProof(request.body);
        if (!proof) return new Response(null, { status: 400, headers });
        const accepted = await store.acceptInvitation(session, proof);
        return new Response(null, { status: accepted ? 204 : 403, headers });
      }

      const { memberships } = await store.read();
      const live = auth.resolve(session);
      if (live?.accountId !== principal.accountId || live.expiresAt !== principal.expiresAt ||
          !permits({ userId: live.accountId, merchantId }, memberships, "vendor.catalog.read", merchantId))
        return new Response(null, { status: 403, headers });
      return Response.json({ merchantId }, { headers });
    } catch {
      return new Response(null, { status: 503, headers });
    }
  };
}
