import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { renderFixtureEntry, renderOrderReview } from "../lib/checkout-review/view.ts";
import { createAuth } from "../lib/server/auth.ts";
import { localReviewRequest } from "../lib/server/local-inventory-enabled.ts";
import { createOrderDraftReaderV1 } from "../tests/fixtures/order-draft-reader-v1.ts";

const port = Number(process.env.SOUQAK_WEB053_PORT ?? "4373");
const hosted = ["RENDER", "VERCEL", "NETLIFY", "CF_PAGES", "K_SERVICE", "FLY_APP_NAME",
  "RAILWAY_ENVIRONMENT", "DYNO", "WEBSITE_SITE_NAME", "AWS_LAMBDA_FUNCTION_NAME",
  "SOUQAK_PREVIEW_MODE"];

if (process.env.SOUQAK_WEB053_LOOPBACK !== "1" || process.env.NODE_ENV === "production"
  || hosted.some((key) => process.env[key] !== undefined)
  || !Number.isInteger(port) || port < 1024 || port > 65535) {
  throw Error("Order Review requires an explicitly enabled local fixture.");
}

const origin = `http://127.0.0.1:${port}`;
const cookie = "souqak_web053_session";
let confirmation = "";
const auth = createAuth(Date.now, (_recipient, purpose, code) => {
  if (purpose === "confirmation") confirmation = code;
});

function seedShopper(which: "a" | "b") {
  const email = `shopper-${which}@web053.invalid`;
  const password = randomBytes(24).toString("hex");
  if (!auth.register(email, password).ok || !auth.confirm(confirmation).ok) {
    throw Error("Unable to create the sample shopper.");
  }
  confirmation = "";
  const login = auth.signIn(email, password);
  const accountId = login.ok ? auth.resolve(login.session)?.accountId : undefined;
  if (!login.ok || !accountId) throw Error("Unable to bind the sample shopper.");
  auth.signOut(login.session);
  return { email, password, accountId };
}

const shoppers = { a: seedShopper("a"), b: seedShopper("b") };
const accounts = new Set(Object.values(shoppers).map(({ accountId }) => accountId));
const revision = "7";
const draft = Object.freeze({
  id: "11111111-1111-4111-8111-11111111111a",
  accountId: shoppers.a.accountId,
  merchantId: "sample-store",
  currency: "SAR" as const,
  lines: [{ productId: "original-product", slug: "sample-headphones", quantity: 2, unitHalalas: 12900, lineHalalas: 25800 }],
  subtotalHalalas: 25800,
  shippingHalalas: null,
  taxHalalas: null,
  totalHalalas: null,
});

const { readOwn } = createOrderDraftReaderV1({
  enabled: true,
  auth,
  permits: (accountId, permission) => accounts.has(accountId) && permission === "shopper.order-draft.read.own",
  poolForAccount: (accountId) => accounts.has(accountId) ? {
    async connect() {
      return {
        async query(sql) {
          // Model the dedicated principal in the isolated reader fixture.
          if (sql === "SELECT current_user = session_user AS dedicated, souqak.shopper_id() AS id") {
            return { rows: [{ dedicated: true, id: accountId }] };
          }
          if (sql === "BEGIN READ ONLY" || sql === "COMMIT" || sql === "ROLLBACK") return { rows: [] };
          throw Error("Unexpected fixture query.");
        },
        release() {},
      };
    },
  } : undefined,
  async readSavedDraft(accountId, id) {
    return accountId === draft.accountId && id === draft.id ? draft : undefined;
  },
});

const styles = new Map([
  ["/storefront.css", "app/(shop)/style.css"],
  ["/controls.css", "app/(shop)/controls.css"],
  ["/review.css", "lib/checkout-review/review.css"],
].map(([route, file]) => [route, readFileSync(new URL("../" + file, import.meta.url), "utf8")]));

function send(response: ServerResponse, status: number, body = "", type = "text/html; charset=utf-8") {
  response.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "private, no-store",
    "Content-Security-Policy": "default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(body);
}

function session(request: IncomingMessage): string {
  const matches = (request.headers.cookie ?? "").split(";")
    .map((part) => part.trim()).filter((part) => part.startsWith(cookie + "="));
  return matches.length === 1 ? matches[0].slice(cookie.length + 1) : "";
}

async function handle(request: IncomingMessage, response: ServerResponse) {
  const headers = new Headers();
  for (let index = 0; index < request.rawHeaders.length; index += 2) {
    headers.append(request.rawHeaders[index], request.rawHeaders[index + 1]);
  }
  const fetchSite = headers.get("sec-fetch-site");
  const path = request.url ?? "";
  if (request.socket.remoteAddress !== "127.0.0.1" || !localReviewRequest(headers, origin)
    || (fetchSite !== null && fetchSite !== "same-origin" && fetchSite !== "none")
    || !/^\/[A-Za-z0-9./-]*$/.test(path)) return send(response, 404);

  const signIn = /^\/(ar|en)\/shopper\/([ab])$/.exec(path);
  if (signIn && request.method === "POST" && headers.get("origin") === origin) {
    const [, locale, which] = signIn;
    const shopper = shoppers[which as "a" | "b"];
    const login = auth.signIn(shopper.email, shopper.password);
    if (!login.ok) return send(response, 503);
    const previous = session(request);
    if (previous) auth.signOut(previous);
    response.writeHead(303, {
      Location: `/${locale}`,
      "Cache-Control": "private, no-store",
      "Set-Cookie": `${cookie}=${login.session}; Path=/; HttpOnly; SameSite=Strict`,
    });
    return response.end();
  }
  if (request.method !== "GET") return send(response, 405);

  const style = styles.get(path);
  if (style) return send(response, 200, style, "text/css; charset=utf-8");
  const entry = /^\/(ar|en)?$/.exec(path);
  if (entry) {
    const locale = entry[1] === "en" ? "en" : "ar";
    const base = `/${locale}/review/${draft.id}`;
    return send(response, 200, renderFixtureEntry(locale, `${base}/${revision}`, `${base}/6`,
      auth.resolve(session(request))?.accountId === draft.accountId));
  }

  const review = /^\/(ar|en)\/review\/([0-9a-fA-F-]{36})\/(0|[1-9][0-9]{0,18})$/.exec(path);
  if (!review) return send(response, 404);
  const locale = review[1] === "en" ? "en" : "ar";
  let owned;
  try {
    owned = await readOwn(session(request), review[2]);
  } catch (error) {
    if (error instanceof Error && ["Denied", "Invalid", "Unavailable"].includes(error.message)) {
      return send(response, 404, renderOrderReview(locale, "denied"));
    }
    throw error;
  }
  if (review[3] !== revision) return send(response, 409, renderOrderReview(locale, "unavailable"));
  return send(response, 200, renderOrderReview(locale, owned));
}

createServer((request, response) => {
  void handle(request, response).catch(() => send(response, 503));
}).listen(port, "127.0.0.1", () => {
  process.stdout.write(`WEB-053 sample order review: ${origin}/en\n`);
});
