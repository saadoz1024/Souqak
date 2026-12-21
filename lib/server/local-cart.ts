import { createHmac, timingSafeEqual } from "node:crypto";
import type { Product } from "../catalog.ts";
import type { SessionResolver } from "./auth.ts";
import { createNativeBasketPriceCheck } from "./basket-price-check.ts";
import { localReviewRequest } from "./local-inventory-enabled.ts";
import { createShopperBasketReader } from "./shopper-basket-reader.ts";
import type { ShopperPoolResolver } from "./shopper-read-transaction.ts";

type Permit = (account: string, permission: "shopper.basket.own", merchant: string) => boolean;
type LocalCartBinding = {
  origin: string;
  scopeKey: Buffer;
  auth: SessionResolver;
  permits: Permit;
  poolForAccount: ShopperPoolResolver;
  products: readonly (Product & { productId: string })[];
};

// Provisioned only by the isolated loopback host. The ordinary app never sets this binding.
const runtime = globalThis as typeof globalThis & { souqakLocalCart?: LocalCartBinding };
const cookieName = "souqak-fixture-session";

function access(headers: Pick<Headers, "get">) {
  const binding = runtime.souqakLocalCart;
  if (process.env.SOUQAK_LOCAL_CART !== "1" || !binding ||
      !localReviewRequest(headers, binding.origin)) return null;
  const cookies = (headers.get("cookie") ?? "").split(";")
    .map(value => value.trim()).filter(value => value.startsWith(cookieName + "="));
  const session = cookies.length === 1 ? cookies[0].slice(cookieName.length + 1) : "";
  const principal = /^[a-f0-9]{64}$/.test(session) ? binding.auth.resolve(session) : undefined;
  return { binding, session, principal };
}

function scopeFor(scopeKey: Buffer, session: string, accountId: string, expiresAt: number) {
  return createHmac("sha256", scopeKey).update(JSON.stringify([session, accountId, expiresAt])).digest("hex");
}

export async function readLocalCart(headers: Pick<Headers, "get">) {
  const current = access(headers);
  if (!current?.principal) return null;
  const { binding, principal, session } = current;
  const merchants = [...new Set(binding.products.map(product => product.store))];
  const permits: Permit = (account, permission, merchant) =>
    account === principal.accountId && binding.auth.resolve(session)?.expiresAt === principal.expiresAt
      && binding.permits(account, permission, merchant);
  const read = createShopperBasketReader(binding.auth,
    (account, permission) => merchants.some(merchant => permits(account, permission, merchant)),
    binding.poolForAccount);
  try {
    const basket = await read(session);
    const lines = basket.items.flatMap(({ slug, quantity, selection }) => {
      if (!quantity || !selection || !permits(principal.accountId, "shopper.basket.own", selection.merchantId))
        return [];
      const product = binding.products.find(product => product.slug === slug && product.store === selection.merchantId);
      if (!product) return [];
      return [{ product, quantity, replaced: product.productId !== selection.productId }];
    });
    return {
      revision: lines.some(line => line.replaced) ? null : basket.revision,
      scope: scopeFor(binding.scopeKey, session, principal.accountId, principal.expiresAt),
      products: lines.map(({ product }) => product),
      quantities: Object.fromEntries(lines.map(({ product, quantity }) => [product.slug, quantity])),
    };
  } catch (error) {
    if (error instanceof Error && error.message === "Denied") return null;
    return "unavailable" as const;
  }
}

function reply(outcome: string, status: number) {
  return Response.json({ outcome }, { status, headers: { "Cache-Control": "no-store" } });
}

async function selection(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let body = "";
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1024) return null;
      body += decoder.decode(value, { stream: true });
    }
    const input: unknown = JSON.parse(body + decoder.decode());
    if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length !== 2 ||
        !("merchantId" in input) || typeof input.merchantId !== "string" ||
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.merchantId) ||
        !("basketRevision" in input) || typeof input.basketRevision !== "string") return null;
    return { merchantId: input.merchantId, basketRevision: input.basketRevision };
  } catch {
    return null;
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function localCartEstimate(request: Request) {
  const current = access(request.headers);
  if (!current) return reply("disabled", 404);
  const { binding, principal, session } = current;
  if (request.headers.get("origin") !== binding.origin) return reply("denied", 403);
  if (!principal) return reply("denied", 401);
  const scope = request.headers.get("x-souqak-cart-scope");
  if (!scope || !/^[a-f0-9]{64}$/.test(scope) ||
      !timingSafeEqual(Buffer.from(scope), Buffer.from(scopeFor(binding.scopeKey, session, principal.accountId, principal.expiresAt))))
    return reply("denied", 403);
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json")
    return reply("invalid", 415);
  const input = await selection(request);
  if (!input) return reply("invalid", 400);

  try {
    const prices = createNativeBasketPriceCheck(binding.auth, (account, permission, merchant) => {
      const resolved = binding.auth.resolve(session);
      return account === principal.accountId && resolved?.accountId === account &&
        resolved.expiresAt === principal.expiresAt && merchant !== undefined &&
        binding.permits(account, permission, merchant);
    }, binding.poolForAccount, input.merchantId);
    const { totalHalalas, items, revision } = await prices.check(session, input.basketRevision);
    return Response.json({
      revision, items, subtotalHalalas: totalHalalas,
      shippingHalalas: null, taxHalalas: null, finalTotalHalalas: null,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "Denied") return reply("denied", 403);
    if (message === "Invalid") return reply("invalid", 400);
    if (message === "Stale") return reply("stale", 409);
    return reply("unavailable", 503);
  }
}
