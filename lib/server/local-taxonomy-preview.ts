/** The taxonomy workspace is a local review on the in-process synthetic database. */
export function localTaxonomyPreview(headers: Pick<Headers, "get">) {
  const env = process.env;
  if (env.SOUQAK_LOCAL_VENDOR_TAXONOMY !== "1" || env.SOUQAK_DATABASE_URL !== "embedded" ||
      !Object.hasOwn(globalThis, "souqakDatabase") || Object.hasOwn(globalThis, "souqakGatedOrigin") ||
      ["RENDER", "VERCEL", "SOUQAK_PREVIEW_MODE"].some(name => env[name] !== undefined)) return false;

  const origin = URL.canParse(env.SOUQAK_ORIGIN ?? "") ? new URL(env.SOUQAK_ORIGIN!) : null;
  if (!origin || origin.origin !== env.SOUQAK_ORIGIN || origin.protocol !== "http:" ||
      origin.hostname !== "127.0.0.1" || !origin.port || headers.get("host") !== origin.host ||
      headers.get("forwarded") !== null) return false;

  const expected = { "x-forwarded-host": origin.host, "x-forwarded-port": origin.port,
    "x-forwarded-proto": "http", "x-forwarded-for": "127.0.0.1" };
  return Object.entries(expected).every(([name, value]) => {
    const given = headers.get(name);
    return given === null || given === value;
  });
}
