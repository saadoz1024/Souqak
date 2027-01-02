/** Enabled only by the direct, in-process synthetic app harness. */
export function localProductReview(headers: Pick<Headers, "get">) {
  return process.env.SOUQAK_LOCAL_VENDOR_PRODUCT_REVIEW === "1" && directEmbeddedVendorRequest(headers);
}

export function directEmbeddedVendorRequest(headers: Pick<Headers, "get">) {
  const env = process.env;
  const local = globalThis as typeof globalThis & { souqakDirectProductReview?: () => boolean };
  const origin = URL.canParse(env.SOUQAK_ORIGIN ?? "") ? new URL(env.SOUQAK_ORIGIN!) : null;
  const suppliedOrigin = headers.get("origin");
  return env.SOUQAK_DATABASE_URL === "embedded" && Object.hasOwn(globalThis, "souqakDatabase") &&
    !Object.hasOwn(globalThis, "souqakGatedOrigin") &&
    !["RENDER", "VERCEL", "SOUQAK_PREVIEW_MODE"].some(name => env[name] !== undefined) &&
    local.souqakDirectProductReview?.() === true &&
    !!origin && origin.origin === env.SOUQAK_ORIGIN && origin.protocol === "http:" &&
    origin.hostname === "127.0.0.1" && !!origin.port && headers.get("host") === origin.host &&
    (suppliedOrigin === null || suppliedOrigin === origin.origin);
}
