import type {
  LocalShopperAuthorization, LocalShopperDependencies, LocalShopperIdentity, LocalShopperScope,
} from "./local-shopper-contract.ts";

const loopbackHost = "127.0.0.1:4372";
const loopbackOrigin = "http://" + loopbackHost;
const hosted = [
  "RENDER", "RENDER_SERVICE_ID", "VERCEL", "VERCEL_ENV", "NETLIFY", "FLY_APP_NAME",
  "RAILWAY_ENVIRONMENT", "K_SERVICE", "DYNO", "AWS_LAMBDA_FUNCTION_NAME", "WEBSITE_INSTANCE_ID",
];
const nextForwarding: Readonly<Record<string, readonly string[]>> = {
  "x-forwarded-for": ["127.0.0.1", "::ffff:127.0.0.1"],
  "x-forwarded-host": [loopbackHost],
  "x-forwarded-port": ["4372"],
  "x-forwarded-proto": ["http"],
};

export function isLocalShopperEnabled(env: LocalShopperDependencies["env"]) {
  return env.SOUQAK_LOCAL_SHOPPER === "1" && env.NODE_ENV !== "production" && !hosted.some(key => env[key]);
}

function localRequest(request: Request, env: LocalShopperDependencies["env"]) {
  if (!isLocalShopperEnabled(env)) return false;
  const { origin, username, password, pathname } = new URL(request.url);
  if (username || password || !pathname.startsWith("/api/local-shopper/")
    || (origin !== loopbackOrigin && origin !== "http://localhost:4372")
    || request.headers.get("host") !== loopbackHost) return false;

  let forwardingFields = 0;
  for (const [name, value] of request.headers) {
    if (name.startsWith("x-forwarded-")) {
      if (!nextForwarding[name]?.includes(value)) return false;
      forwardingFields++;
    } else if (name === "forwarded" || name === "via" || name === "x-real-ip"
      || name.startsWith("cf-") || name.startsWith("x-vercel-") || name.startsWith("x-original-")
      || name === "x-rewrite-url") return false;
  }
  if (forwardingFields !== 0 && forwardingFields !== Object.keys(nextForwarding).length) return false;

  const callerOrigin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  const referer = request.headers.get("referer");
  if (callerOrigin !== null && callerOrigin !== loopbackOrigin) return false;
  if (fetchSite !== null && fetchSite !== "same-origin" && fetchSite !== "none") return false;
  if (referer === null) return true;
  const page = URL.parse(referer);
  return page?.origin === loopbackOrigin && !page.username && !page.password
    && page.pathname.startsWith("/local-shopper/");
}

export function isLocalShopperId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(value)
    && !/\s/.test(value);
}

function active(expiresAt: number, now: number) {
  return Number.isSafeInteger(expiresAt) && expiresAt > now;
}

export function authorizeLocalShopper(request: Request, deps: LocalShopperDependencies,
  selectScope: (identity: LocalShopperIdentity) => LocalShopperScope): LocalShopperAuthorization | null {
  try {
    if (!localRequest(request, deps.env)) return null;
    const now = deps.now();
    const currentIdentity = deps.resolveIdentity(request);
    if (!Number.isSafeInteger(now) || !currentIdentity || !isLocalShopperId(currentIdentity.accountId)
      || !isLocalShopperId(currentIdentity.sessionGeneration) || !active(currentIdentity.expiresAt, now)) return null;
    const identity = Object.freeze({
      accountId: currentIdentity.accountId,
      sessionGeneration: currentIdentity.sessionGeneration,
      expiresAt: currentIdentity.expiresAt,
    });
    const currentMembership = deps.resolveMembership(identity);
    if (!currentMembership || currentMembership.accountId !== identity.accountId
      || currentMembership.role !== "shopper" || !isLocalShopperId(currentMembership.tenantId)
      || !isLocalShopperId(currentMembership.membershipId) || !isLocalShopperId(currentMembership.generation)
      || !active(currentMembership.expiresAt, now)) return null;
    const membership = Object.freeze({
      accountId: currentMembership.accountId,
      tenantId: currentMembership.tenantId,
      membershipId: currentMembership.membershipId,
      role: currentMembership.role,
      generation: currentMembership.generation,
      expiresAt: currentMembership.expiresAt,
    });
    const selected = selectScope(identity);
    if (!/^[a-z][a-z0-9.-]{1,79}$/.test(selected.action) || /\s/.test(selected.action)
      || !isLocalShopperId(selected.parent.kind) || !isLocalShopperId(selected.parent.id)) return null;
    const parent = Object.freeze({ kind: selected.parent.kind, id: selected.parent.id });
    const scope = Object.freeze({ action: selected.action, parent });
    const grant = deps.resolveGrant(membership, scope);
    if (!grant || grant.source !== "fixture" || grant.action !== scope.action
      || grant.parent.kind !== parent.kind || grant.parent.id !== parent.id || grant.accountId !== identity.accountId
      || grant.sessionGeneration !== identity.sessionGeneration || grant.tenantId !== membership.tenantId
      || grant.membershipId !== membership.membershipId || grant.generation !== membership.generation
      || !isLocalShopperId(grant.revision) || !active(grant.expiresAt, now)) return null;

    return Object.freeze({
      identity, membership,
      grant: Object.freeze({
        ...scope, accountId: identity.accountId, sessionGeneration: identity.sessionGeneration,
        tenantId: membership.tenantId, membershipId: membership.membershipId, generation: membership.generation,
        source: grant.source, revision: grant.revision, expiresAt: grant.expiresAt,
      }),
    });
  } catch {
    return null;
  }
}

export function sameLocalShopperAuthorization(a: LocalShopperAuthorization, b: LocalShopperAuthorization) {
  return a.identity.accountId === b.identity.accountId
    && a.identity.sessionGeneration === b.identity.sessionGeneration && a.identity.expiresAt === b.identity.expiresAt
    && a.membership.tenantId === b.membership.tenantId && a.membership.membershipId === b.membership.membershipId
    && a.membership.generation === b.membership.generation && a.membership.expiresAt === b.membership.expiresAt
    && a.grant.action === b.grant.action && a.grant.parent.kind === b.grant.parent.kind
    && a.grant.parent.id === b.grant.parent.id && a.grant.revision === b.grant.revision
    && a.grant.expiresAt === b.grant.expiresAt;
}

export function localShopperResponse(status: number, body: unknown) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (status === 405) headers.set("Allow", "GET");
  return Response.json(body, { status, headers });
}

export function localShopperDenied() {
  return localShopperResponse(404, { error: "denied" });
}

export const closedLocalShopperDependencies: LocalShopperDependencies = Object.freeze({
  env: process.env,
  now: Date.now,
  resolveIdentity: () => null,
  resolveMembership: () => null,
  resolveGrant: () => null,
});
