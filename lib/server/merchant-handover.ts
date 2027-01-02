import { permits } from "../membership.ts";
import type { SessionResolver } from "./auth.ts";
import { createTeamRepository } from "./team-repository.ts";

const headers = { "Cache-Control": "no-store" };
const bearer = /^Bearer ([a-f0-9]{64})$/i;

async function readBody(body: ReadableStream<Uint8Array> | null, limit: number) {
  if (!body) return null;
  const reader = body.getReader();
  const bytes = new Uint8Array(limit);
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
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length));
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
      const session = request.headers.get("authorization")?.match(bearer)?.[1];
      const principal = session && auth.resolve(session);
      if (!session || !principal) return new Response(null, { status: 401, headers });
      if (new URL(request.url).search) return new Response(null, { status: 400, headers });

      const store = stores.get(merchantId);
      if (!store) return new Response(null, { status: 403, headers });
      if (request.method === "POST") {
        if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "text/plain")
          return new Response(null, { status: 415, headers });
        const proof = await readBody(request.body, 64);
        if (!proof || !/^[a-f0-9]{64}$/.test(proof)) return new Response(null, { status: 400, headers });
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

/** Bound only by the protected local fixture launcher. */
export function createMerchantInvitationIssuance(
  pool: Parameters<typeof createTeamRepository>[0],
  auth: SessionResolver,
  merchantIds: readonly string[],
  fixtureAccounts: ReadonlySet<string>,
  clock: () => number = Date.now,
) {
  const stores = new Map(merchantIds.map(merchantId =>
    [merchantId, createTeamRepository(pool, auth, merchantId, clock, () => false)] as const));

  return async function issueInvitation(request: Request, merchantId: string): Promise<Response> {
    if (request.method !== "POST")
      return new Response(null, { status: 405, headers: { ...headers, Allow: "POST" } });

    try {
      const session = request.headers.get("authorization")?.match(bearer)?.[1];
      const principal = session && auth.resolve(session);
      if (!session || !principal) return new Response(null, { status: 401, headers });
      if (new URL(request.url).search) return new Response(null, { status: 400, headers });
      if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
        return new Response(null, { status: 415, headers });

      const body = await readBody(request.body, 2048);
      let input: unknown;
      try { input = body && JSON.parse(body); } catch { /* invalid JSON */ }
      if (!input || typeof input !== "object" || Array.isArray(input) ||
          Object.keys(input).length !== 2 || !("accountId" in input) || typeof input.accountId !== "string" ||
          !("grant" in input))
        return new Response(null, { status: 400, headers });

      const store = stores.get(merchantId);
      if (!store || !fixtureAccounts.has(principal.accountId) || !fixtureAccounts.has(input.accountId))
        return new Response(null, { status: 403, headers });
      const proof = await store.issueInvitation(session, input.accountId, input.grant);
      return proof
        ? Response.json({ proof }, { status: 201, headers })
        : new Response(null, { status: 403, headers });
    } catch {
      return new Response(null, { status: 503, headers });
    }
  };
}

export function createMerchantInvitationCancellation(
  pool: Parameters<typeof createTeamRepository>[0],
  auth: SessionResolver,
  merchantIds: readonly string[],
  fixtureAccounts: ReadonlySet<string>,
) {
  const stores = new Map(merchantIds.map(merchantId =>
    [merchantId, createTeamRepository(pool, auth, merchantId, Date.now, () => false)] as const));

  return async function cancelInvitation(request: Request, merchantId: string): Promise<Response> {
    if (request.method !== "POST")
      return new Response(null, { status: 405, headers: { ...headers, Allow: "POST" } });

    try {
      const session = request.headers.get("authorization")?.match(bearer)?.[1];
      const principal = session && auth.resolve(session);
      if (!session || !principal) return new Response(null, { status: 401, headers });
      if (new URL(request.url).search) return new Response(null, { status: 400, headers });
      if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
        return new Response(null, { status: 415, headers });

      const body = await readBody(request.body, 2048);
      let input: unknown;
      try { input = body && JSON.parse(body); } catch { /* invalid JSON */ }
      if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length !== 2 ||
          !("accountId" in input) || typeof input.accountId !== "string" ||
          !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(input.accountId) ||
          !("revision" in input) || typeof input.revision !== "string" ||
          !/^(0|[1-9][0-9]{0,18})$/.test(input.revision) || BigInt(input.revision) > 9223372036854775807n)
        return new Response(null, { status: 400, headers });

      const store = stores.get(merchantId);
      if (!store || !fixtureAccounts.has(principal.accountId) || !fixtureAccounts.has(input.accountId))
        return new Response(null, { status: 403, headers });

      const cancelled = await store.cancel(input.revision, session, input.accountId);
      return new Response(null, { status: cancelled ? 204 : 403, headers });
    } catch {
      return new Response(null, { status: 503, headers });
    }
  };
}
