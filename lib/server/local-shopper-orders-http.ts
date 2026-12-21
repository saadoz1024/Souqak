import { createServer } from "node:http";
import { Readable } from "node:stream";
import { customerTest, resolveLocalShopperCustomer } from "../customer-test/http.ts";
import { isLocalShopperEnabled, localShopperDenied } from "./local-shopper-authority.ts";
import { localShopperReadMethodDenied } from "./local-shopper-orders-read.ts";
import type { LocalShopperDependencies } from "./local-shopper-contract.ts";
import { bindPostgresShopperOrderHandlers } from "./shopper-order-handlers.ts";

const host = "127.0.0.1";
const authority = host + ":4372";
const origin = "http://" + authority;
const orderPath = /^\/api\/local-shopper\/orders(?:\/([A-Za-z0-9_-]{1,80}))?$/;
const customerAction = /^\/api\/customer-test\/[a-z-]+$/;

export async function startLocalShopperOrdersHttp(
  deps: Pick<LocalShopperDependencies, "resolveMembership" | "resolveGrant">,
  poolForShopper: Parameters<typeof bindPostgresShopperOrderHandlers>[1],
  { isolatedTestPort = false } = {},
) {
  const enabled = () => isLocalShopperEnabled(process.env) && process.env.SOUQAK_LOCAL_CUSTOMER_TEST === "1";
  if (!enabled()) throw new Error("Local shopper order reads are disabled");
  if (isolatedTestPort && process.env.NODE_ENV !== "test") throw new Error("Isolated test port requires a test fixture");

  const handlers = bindPostgresShopperOrderHandlers({
    ...deps,
    env: process.env,
    now: Date.now,
    resolveIdentity: request => enabled() ? resolveLocalShopperCustomer(request) : null,
  }, poolForShopper);

  const server = createServer({ requestTimeout: 5_000, headersTimeout: 5_000 }, async (incoming, outgoing) => {
    let response = localShopperDenied();
    try {
      const path = incoming.url ?? "";
      const order = orderPath.exec(path);
      const j1 = path === "/customer/test" || customerAction.test(path);
      const method = incoming.method;
      if (enabled() && (order || j1) && method && incoming.socket.remoteAddress === host
        && incoming.headers.host === authority
        && !Object.keys(incoming.headers).some(name => name.startsWith("x-forwarded-"))) {
        if (order && method !== "GET") {
          response = localShopperReadMethodDenied();
        } else {
          const headers = new Headers();
          for (const [name, value] of Object.entries(incoming.headers)) {
            if (typeof value === "string") headers.set(name, value);
          }
          const request = new Request(origin + path, {
            method, headers,
            ...(j1 && method === "POST" ? {
              body: Readable.toWeb(Readable.from(incoming.iterator({ destroyOnReturn: false }))), duplex: "half",
            } : {}),
          } as RequestInit);
          if (!order) response = await customerTest(request);
          else if (order[1]) response = await handlers.detail(request, order[1]);
          else response = await handlers.list(request);
        }
      }
    } catch {
      response = localShopperDenied();
    }
    incoming.resume();
    const headers: Record<string, string | string[]> = Object.fromEntries(response.headers);
    const cookies = response.headers.getSetCookie();
    if (cookies.length) headers["set-cookie"] = cookies;
    outgoing.writeHead(response.status, headers);
    outgoing.end(await response.text());
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(isolatedTestPort ? 0 : 4372, host, () => {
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
