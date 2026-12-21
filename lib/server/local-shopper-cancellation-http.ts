import { createServer } from "node:http";
import { Readable } from "node:stream";
import {
  authorizeLocalShopper, isLocalShopperEnabled, isLocalShopperId, localShopperDenied, localShopperResponse,
} from "./local-shopper-authority.ts";
import {
  cancellationHost, cancellationOrigin, cancellationPath, exactCancellationPath,
  createLocalShopperCancellationRepository, readLocalShopperCancellationOrders,
} from "./local-shopper-cancellation-repository.ts";
import type { LocalShopperDependencies } from "./local-shopper-contract.ts";

const maxBodyBytes = 2048;

async function readInput(request: Request): Promise<Record<string, unknown> | null> {
  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (contentType !== "application/json" || !request.body) return null;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(maxBodyBytes);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > maxBodyBytes) {
        void reader.cancel().catch(() => {});
        return null;
      }
      bytes.set(value, length);
      length += value.length;
    }
    const input: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length)));
    return input !== null && typeof input === "object" && !Array.isArray(input)
      ? input as Record<string, unknown> : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function positiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export async function startLocalShopperCancellationHttp(
  pool: Parameters<typeof createLocalShopperCancellationRepository>[0], deps: LocalShopperDependencies,
  { isolatedTestPort = false } = {},
) {
  const enabled = () => isLocalShopperEnabled(process.env) && isLocalShopperEnabled(deps.env);
  if (!enabled()) throw new Error("Local shopper cancellation is disabled");
  if (isolatedTestPort && deps.env.NODE_ENV !== "test") throw new Error("Isolated test port requires a test fixture");

  const guardedDeps: LocalShopperDependencies = {
    ...deps,
    resolveIdentity: request => enabled() ? deps.resolveIdentity(request) : null,
  };
  const cancel = createLocalShopperCancellationRepository(pool, guardedDeps);
  async function handle(request: Request) {
    if (!exactCancellationPath(request)) return localShopperDenied();
    if (request.method === "GET") return readLocalShopperCancellationOrders(pool, guardedDeps, request);
    if (request.method !== "POST") {
      const response = localShopperResponse(405, { error: "method" });
      response.headers.set("Allow", "GET, POST");
      return response;
    }

    const body = await readInput(request);
    const orderRef = body?.orderRef;
    if (!body || !isLocalShopperId(orderRef)) return localShopperDenied();
    const { attemptRef, expectedRevision } = body;
    if (Object.keys(body).length !== 3 || !isLocalShopperId(attemptRef) || !positiveInteger(expectedRevision)) {
      const access = authorizeLocalShopper(request, guardedDeps, () => ({
        action: "shopper.aftercare.cancel.submit", parent: { kind: "order", id: orderRef },
      }));
      return access ? localShopperResponse(400, { error: "invalid" }) : localShopperDenied();
    }
    const result = await cancel(request, { orderRef, attemptRef, expectedRevision });
    switch (result.status) {
      case "cancelled": return localShopperResponse(200, result);
      case "conflict": return localShopperResponse(409, { error: "conflict" });
      case "invalid": return localShopperResponse(400, { error: "invalid" });
      case "denied": return localShopperDenied();
      case "unavailable": return localShopperResponse(503, { error: "unavailable" });
    }
  }

  const server = createServer({ requestTimeout: 5_000, headersTimeout: 5_000 }, async (incoming, outgoing) => {
    let response = localShopperDenied();
    try {
      if (enabled() && incoming.socket.remoteAddress === "127.0.0.1" && incoming.url === cancellationPath
        && incoming.headers.host === cancellationHost && incoming.method
        && !Object.keys(incoming.headers).some(name => name.startsWith("x-forwarded-"))) {
        const headers = new Headers();
        for (const [name, value] of Object.entries(incoming.headers)) {
          if (typeof value === "string") headers.set(name, value);
        }
        const request = new Request(cancellationOrigin + cancellationPath, {
          method: incoming.method, headers,
          ...(incoming.method === "POST" ? {
            body: Readable.toWeb(Readable.from(incoming.iterator({ destroyOnReturn: false }))), duplex: "half",
          } : {}),
        } as RequestInit);
        response = await handle(request);
      }
    } catch {
      response = localShopperDenied();
    }
    incoming.resume();
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(await response.text());
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(isolatedTestPort ? 0 : 4372, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a loopback TCP address");
  return {
    port: address.port,
    close: () => new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    }),
  };
}
