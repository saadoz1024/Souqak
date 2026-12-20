function localOrigin() {
  const origin = process.env.SOUQAK_DASHBOARD_ORIGIN;
  const match = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/.exec(origin ?? "");
  return match && Number(match[1]) >= 1024 && Number(match[1]) <= 65535
    ? origin
    : undefined;
}

function matchesIfPresent(
  headers: Pick<Headers, "get">,
  name: string,
  expected: string,
) {
  const value = headers.get(name);
  return value === null || value === expected;
}

// This page is only for loopback review until the merchant inventory route is wired.
export function localInventoryEnabled(headers: Pick<Headers, "get">): boolean {
  const origin = localOrigin();
  const suppliedOrigin = headers.get("origin");
  return (
    process.env.SOUQAK_LOCAL_INVENTORY === "1" &&
    process.env.RENDER === undefined &&
    process.env.VERCEL === undefined &&
    process.env.SOUQAK_PREVIEW_MODE === undefined &&
    !Object.hasOwn(globalThis, "souqakGatedOrigin") &&
    !!origin &&
    headers.get("host") === origin.slice("http://".length) &&
    (suppliedOrigin === null || suppliedOrigin === origin) &&
    headers.get("forwarded") === null &&
    matchesIfPresent(
      headers,
      "x-forwarded-host",
      origin.slice("http://".length),
    ) &&
    matchesIfPresent(
      headers,
      "x-forwarded-port",
      origin.slice("http://127.0.0.1:".length),
    ) &&
    matchesIfPresent(headers, "x-forwarded-proto", "http") &&
    matchesIfPresent(headers, "x-forwarded-for", "127.0.0.1")
  );
}
