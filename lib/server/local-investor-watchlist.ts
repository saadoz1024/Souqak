import { app, type App } from "./request.ts";

const right = "investor.watchlist.own";

/** The isolated account fixture binds an embedded database in this process. */
export async function localStoredWatchlist(headers: Pick<Headers, "get">) {
  const env = process.env;
  if (env.SOUQAK_LOCAL_STORED_INVESTOR_WATCHLIST !== "1" || env.SOUQAK_DATABASE_URL !== "embedded" ||
      !Object.hasOwn(globalThis, "souqakDatabase") || Object.hasOwn(globalThis, "souqakGatedOrigin") ||
      ["RENDER", "VERCEL", "SOUQAK_PREVIEW_MODE"].some(name => env[name] !== undefined)) return null;

  const origin = URL.canParse(env.SOUQAK_ORIGIN ?? "") ? new URL(env.SOUQAK_ORIGIN!) : null;
  if (!origin || origin.origin !== env.SOUQAK_ORIGIN || origin.protocol !== "http:" ||
      origin.hostname !== "127.0.0.1" || !origin.port || headers.get("host") !== origin.host ||
      headers.get("forwarded") !== null) return null;
  const forwarded = { "x-forwarded-host": origin.host, "x-forwarded-port": origin.port,
    "x-forwarded-proto": "http", "x-forwarded-for": "127.0.0.1" };
  if (Object.entries(forwarded).some(([name, expected]) => {
    const value = headers.get(name);
    return value !== null && value !== expected;
  })) return null;
  return app();
}

export async function watchlistMember(service: App, headers: Headers, expectedBusiness?: string) {
  const businesses = await service.who.businesses(headers);
  const matches = businesses?.filter(business => business.active && business.permissions.includes(right));
  if (matches?.length !== 1) return null;
  const business = matches[0]!;
  return expectedBusiness === undefined || business.id === expectedBusiness
    ? service.who.member(headers, business.id) : null;
}
