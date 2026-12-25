// Signing in with Google or Apple: OpenID Connect, authorization code flow with PKCE. Server only.
//
// The way of one sign-in:
//   1. start     our button. The browser gets one random secret as a cookie. State, nonce and the PKCE code are
//                made from it, so an answer counts only in the browser that asked. The database keeps the hash of
//                the state and gives it out once.
//   2. callback  the company sends the person back with a code. We trade it for a token, server to server, and
//                check the token's key, issuer, audience, nonce and time.
//   3. The account is found by the company's SUBJECT, never by the email address alone. An address that already
//      has an account needs that account's password first (join). A new address becomes a new account.
//   Afterwards the person sees the companies on the security page and removes one with the password (links, unlink).
//
// Settings: SOUQAK_OIDC_GOOGLE_* and SOUQAK_OIDC_APPLE_* (integrations.ts). Without them nothing is offered here.
// A new account also needs SOUQAK_REGISTRATION=1 (access-switches.ts).
// The address to register at the company: <SOUQAK_ORIGIN>/api/account/openid/<google or apple>/callback
import { createHash, createHmac, createPublicKey, randomBytes, randomUUID, timingSafeEqual, verify, type JsonWebKey } from "node:crypto";
import { nextPage } from "../sign-in.ts";
import { isOpen } from "./access-switches.ts";
import { createPostgresAccountStore } from "./account-store.ts";
import { readTexts, refused } from "./account.ts";
import { limits, normalizeEmail } from "./auth.ts";
import type { Query } from "./db.ts";
import { isLocal, readIntegrations, type OpenId } from "./integrations.ts";
import type { Accounts } from "./request.ts";
import { answer, refuse, send } from "./route.ts";
import { deviceOf, securityLimits, type Result } from "./security.ts";
import type { Cookie } from "./session-cookie.ts";

type Name = OpenId["name"];

export const openIdLimits = Object.freeze({
  // From our button until the person comes back, and from there until the password is typed.
  askMs: 600_000,
  joinMs: 600_000,
  // The company's clock and ours may differ this much.
  skewMs: 60_000,
  callMs: 8_000,
  // How long the company's addresses and keys are kept, and how soon an unknown key may make us ask again.
  keepMs: 3_600_000,
  keysAgainMs: 30_000,
});

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const token = () => randomBytes(32).toString("hex");
const same = (a: string, b: string) => timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));

/** Only `code` reaches the log, so it is one of our own words and never something that the company sent. */
const problem = (code: string) => Object.assign(new Error("Sign-in with a company: " + code), { code });

// ---------------------------------------------------------------- Talking to the company

/** The text of a body, or null when it is longer than allowed. */
async function limitedText(body: ReadableStream<Uint8Array> | null, limit: number) {
  const chunks: Uint8Array[] = [];
  let length = 0;
  const reader = body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > limit) {
      void reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const asObject = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

type Fetch = (address: string, init: RequestInit) => Promise<Response>;

async function askCompany(fetch: Fetch, address: string, form?: URLSearchParams) {
  const response = await fetch(address, {
    method: form ? "POST" : "GET", redirect: "manual", cache: "no-store",
    signal: AbortSignal.timeout(openIdLimits.callMs),
    headers: { Accept: "application/json", ...(form && { "Content-Type": "application/x-www-form-urlencoded" }) },
    ...(form && { body: form.toString() }),
  });
  const text = await limitedText(response.body, 262_144);
  if (!response.ok) throw problem("status_" + response.status);
  let value: unknown;
  try { value = JSON.parse(text ?? ""); } catch { /* The next line reports it. */ }
  return asObject(value) ?? (() => { throw problem("not_json"); })();
}

/** An address that the company names for itself. Only the test company is reached without encryption. */
function endpoint(value: unknown, issuer: string) {
  const url = typeof value === "string" && URL.canParse(value) ? new URL(value) : null;
  const plain = url?.protocol === "http:" && issuer.startsWith("http:") && isLocal(url);
  if (!url || (url.protocol !== "https:" && !plain)) throw problem("endpoint");
  return url.href;
}

type Places = { authorize: string; token: string; keys: string };
type Key = JsonWebKey & { kid?: string; use?: string; alg?: string };

const algorithms: Record<string, { kty: string; crv?: string }> = {
  RS256: { kty: "RSA" }, ES256: { kty: "EC", crv: "P-256" },
};

/** What a checked token says. `email` is empty unless the company says that it has checked the address. */
export type Checked = Readonly<{ subject: string; email: string }>;

function readPart(part: string) {
  if (!/^[A-Za-z0-9_-]+$/.test(part)) return null;
  try { return asObject(JSON.parse(Buffer.from(part, "base64url").toString("utf8"))); } catch { return null; }
}

/** Google also writes its own issuer without https://, as its documentation says. */
const issuedBy = ({ name, issuer }: OpenId, iss: unknown) =>
  iss === issuer || (name === "google" && issuer === "https://accounts.google.com" && iss === "accounts.google.com");

/** Everything that the browser's secret stands for. The database never sees any of it. */
const fromSecret = (secret: string, what: "state" | "nonce" | "verifier") =>
  createHmac("sha256", secret).update(what).digest("hex");

export function createOpenIdClient({ fetch = globalThis.fetch, clock = Date.now }: { fetch?: Fetch; clock?: () => number } = {}) {
  const places = new Map<string, { at: number; value: Places }>();
  const keys = new Map<string, { at: number; value: Key[] }>();
  const fresh = (kept: { at: number } | undefined, ms: number) => kept !== undefined && clock() - kept.at < ms;

  async function placesOf({ issuer }: OpenId): Promise<Places> {
    const kept = places.get(issuer);
    if (kept && fresh(kept, openIdLimits.keepMs)) return kept.value;
    const found = await askCompany(fetch, issuer.replace(/\/$/, "") + "/.well-known/openid-configuration");
    if (found.issuer !== issuer) throw problem("other_issuer");
    const value = { authorize: endpoint(found.authorization_endpoint, issuer),
      token: endpoint(found.token_endpoint, issuer), keys: endpoint(found.jwks_uri, issuer) };
    places.set(issuer, { at: clock(), value });
    return value;
  }

  async function keyFor(company: OpenId, kid: string): Promise<Key> {
    const find = (list: Key[]) => list.find(key => key.kid === kid);
    const kept = keys.get(company.issuer);
    const known = kept && fresh(kept, openIdLimits.keepMs) ? find(kept.value) : undefined;
    if (known) return known;
    // The company may have changed its keys. Invented names must not make us ask again and again.
    if (fresh(kept, openIdLimits.keysAgainMs)) throw problem("key");
    const { keys: list } = await askCompany(fetch, (await placesOf(company)).keys);
    if (!Array.isArray(list)) throw problem("keys");
    const value = list.filter(key => asObject(key)) as Key[];
    keys.set(company.issuer, { at: clock(), value });
    return find(value) ?? (() => { throw problem("key"); })();
  }

  async function check(company: OpenId, idToken: unknown, nonce: string): Promise<Checked> {
    const parts = typeof idToken === "string" ? idToken.split(".") : [];
    const header = parts.length === 3 ? readPart(parts[0]!) : null;
    const claims = header && readPart(parts[1]!);
    if (!claims) throw problem("token");
    const { alg, kid } = header;
    // The list is ours: a token must not choose "none", or a shared secret.
    const wanted = typeof alg === "string" && Object.hasOwn(algorithms, alg) ? algorithms[alg] : undefined;
    if (!wanted || typeof kid !== "string" || header.crit !== undefined) throw problem("algorithm");
    const jwk = await keyFor(company, kid);
    if (jwk.kty !== wanted.kty || jwk.crv !== wanted.crv || (jwk.use ?? "sig") !== "sig" || (jwk.alg ?? alg) !== alg)
      throw problem("key");
    const key = createPublicKey({ key: jwk, format: "jwk" });
    if (wanted.kty === "RSA" && (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) throw problem("key");
    if (!verify("sha256", Buffer.from(parts[0] + "." + parts[1]), { key, dsaEncoding: "ieee-p1363" },
      Buffer.from(parts[2]!, "base64url"))) throw problem("signature");

    if (!issuedBy(company, claims.iss)) throw problem("issuer");
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (audience.length !== 1 || audience[0] !== company.clientId
      || (claims.azp !== undefined && claims.azp !== company.clientId)) throw problem("audience");
    if (typeof claims.nonce !== "string" || !same(claims.nonce, nonce)) throw problem("nonce");
    const now = clock(), { skewMs, askMs } = openIdLimits;
    const { exp, iat, nbf = 0 } = claims;
    if (typeof exp !== "number" || typeof iat !== "number" || typeof nbf !== "number") throw problem("time");
    // The conditions say what is right, so that a time that is not a number is refused too.
    if (!(exp * 1000 > now - skewMs && nbf * 1000 <= now + skewMs
      && iat * 1000 <= now + skewMs && iat * 1000 > now - askMs - skewMs)) throw problem("time");
    const { sub, email, email_verified: verified } = claims;
    if (typeof sub !== "string" || !sub || sub.length > 255) throw problem("subject");
    // Apple writes true as a text.
    const checked = verified === true || verified === "true";
    return { subject: sub, email: checked && typeof email === "string" ? normalizeEmail(email) : "" };
  }

  return {
    /** Where the browser goes to sign in at the company. */
    async address(company: OpenId, returnTo: string, secret: string): Promise<string> {
      // Whoever runs the test company can be anybody. It opens no account where real people sign in.
      if (company.issuer.startsWith("http:") && !returnTo.startsWith("http:")) throw problem("test_company");
      const url = new URL((await placesOf(company)).authorize);
      const asked: Record<string, string> = {
        response_type: "code", client_id: company.clientId, redirect_uri: returnTo, scope: company.scopes.join(" "),
        state: fromSecret(secret, "state"), nonce: fromSecret(secret, "nonce"), code_challenge_method: "S256",
        code_challenge: createHash("sha256").update(fromSecret(secret, "verifier")).digest("base64url"),
        // Apple demands it as soon as the name or the address is asked for.
        ...(company.name === "apple" && { response_mode: "form_post" }),
      };
      for (const [name, value] of Object.entries(asked)) url.searchParams.set(name, value);
      return url.href;
    },
    /** Trades the code for a token and checks it. Never tried twice: a code works once. */
    async trade(company: OpenId, returnTo: string, secret: string, code: string): Promise<Checked> {
      const { id_token: idToken } = await askCompany(fetch, (await placesOf(company)).token, new URLSearchParams({
        grant_type: "authorization_code", code, redirect_uri: returnTo, client_id: company.clientId,
        client_secret: company.clientSecret, code_verifier: fromSecret(secret, "verifier"),
      }));
      return check(company, idToken, fromSecret(secret, "nonce"));
    },
  };
}

// ---------------------------------------------------------------- What the database keeps

/** Everything that stands for a secret, a subject or an address is hashed. Times are milliseconds. */
export type OpenIdStore = Readonly<{
  throttle(key: string, limit: number, windowMs: number, time: number): number | undefined | Promise<number | undefined>;
  ask(state: string, company: Name, next: string, expiresAt: number, time: number): Promise<void>;
  /** The page to open afterwards, once. Undefined when the state is unknown, over, used or another company's. */
  take(state: string, company: Name, time: number): Promise<string | undefined>;
  /**
   * done, code: the session is open, or waits for the second step. join: the address has an account, and the
   * ticket waits for its password. closed: a new account, but registration is closed. email: no checked address.
   */
  signIn(found: SignInRequest): Promise<{ outcome: "done" | "code" | "join" | "closed" | "email"; accountId?: string }>;
  waiting(ticket: string, time: number): Promise<{ company: Name; emailKey: string; next: string } | undefined>;
  /** Joins the ticket's subject to the account of this session. With `code` it happens after the second step. */
  join(ticket: string, session: string, expiresAt: number, time: number): Promise<"done" | "code" | "missing">;
  /** The companies that open the account of this session, or null when it is over. For the signed-in person's query. */
  links(session: string, time: number): Promise<readonly CompanyLink[] | null>;
  /** For the query that withPassword gives: anywhere else the database refuses it. Ends every other session too. */
  unlink(session: string, company: Name, time: number): Promise<void>;
}>;

export type CompanyLink = Readonly<{ company: Name; linkedAt: string }>;

export type SignInRequest = Readonly<{
  company: Name; subject: string; emailKey: string | null; open: boolean; next: string; device: string; time: number;
  /** For a new account. The address is the readable one, and is saved with the account. */
  id: string; salt: Buffer; hash: Buffer; address: string | null;
  session: string; sessionEnds: number; ticket: string; ticketEnds: number;
}>;

export function createPostgresOpenIdStore(query: Query): OpenIdStore {
  const { throttle } = createPostgresAccountStore(query);
  async function call(name: string, ...params: unknown[]) {
    const marks = params.map((_, i) => "$" + (i + 1)).join(",");
    return (await query(`SELECT * FROM auth_private.${name}(${marks})`, params)).rows[0];
  }
  return {
    throttle,
    async ask(...step) { await call("openid_ask", ...step); },
    async take(...step) {
      const next = (await call("openid_take", ...step))?.openid_take;
      return typeof next === "string" ? next : undefined;
    },
    async signIn(r) {
      const row = await call("openid_sign_in", r.company, r.subject, r.emailKey, r.open, r.id, r.salt, r.hash,
        r.session, r.sessionEnds, r.ticket, r.ticketEnds, r.next, r.device, r.time, r.address);
      const outcome = row?.outcome as "done" | "code" | "join" | "closed" | "email";
      return { outcome, ...(row?.person_id ? { accountId: String(row.person_id) } : {}) };
    },
    async waiting(...step) {
      const row = await call("openid_waiting_for", ...step);
      return row && { company: row.company as Name, emailKey: String(row.email_key), next: String(row.next) };
    },
    async join(...step) { return (await call("openid_join", ...step))?.openid_join as "done" | "code" | "missing"; },
    async links(...step) { return (await call("openid_own_links", ...step))?.openid_own_links as readonly CompanyLink[] | null; },
    async unlink(...step) { await call("openid_unlink", ...step); },
  };
}

// ---------------------------------------------------------------- HTTP

/** What the sign-in page has to say. It gets the word as ?answer=, with ?company= and ?next= beside it. */
export type OpenIdAnswer = "join" | "code" | "wait" | "cancelled" | "again" | "email" | "closed" | "failed";

/**
 * Of this browser only. While it is at the company: the secret. While we wait for a password: the ticket and the
 * address, so that the address stands nowhere in the database.
 */
function openIdCookie(origin: string): Cookie {
  const { protocol, port } = new URL(origin);
  const name = protocol === "https:" ? "__Host-souqak-openid" : "souqak-openid-" + port;
  return {
    read(headers) {
      const found = (headers.get("cookie") ?? "").split(";").map(pair => pair.trim())
        .filter(pair => pair.startsWith(name + "="));
      const value = found.length === 1 ? found[0]!.slice(name.length + 1) : "";
      return /^[a-f0-9]{64}(?:\.[A-Za-z0-9_-]{4,340})?$/.test(value) ? value : null;
    },
    // Lax: it comes along when the company sends the person back, and never with a POST of another site.
    write: value => `${name}=${value ?? ""}; Path=/; Max-Age=${value ? openIdLimits.askMs / 1000 : 0}`
      + "; HttpOnly; Secure; SameSite=Lax",
  };
}

function goTo(location: string, ...cookies: string[]) {
  // The address we come from holds the company's code.
  const headers = new Headers({ Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}

const back = (company: Name, said: OpenIdAnswer, next = "/", ...cookies: string[]) =>
  goTo("/sign-in?" + new URLSearchParams({ company, answer: said, ...(next !== "/" && { next }) }), ...cookies);

// A longer address than this is not one of our pages.
const pageAfter = (value: unknown) => {
  const next = nextPage(value);
  return next.length > 1000 ? "/" : next;
};

const signedOut = () => refuse(401, "signed_out");

/** Why the password did not open the step. As security-http.ts says it. */
function notRemoved(result: Extract<Result<unknown>, { ok: false }>): Response {
  if (result.code === "signed_out") return signedOut();
  if (result.code === "wrong") return refuse(403, "wrong", { field: result.field });
  return result.code === "too_many" ? refused(result) : send(result);
}

/** The signed-in person, with the session itself: the database checks it again. */
async function askerOf(parts: Accounts, headers: Headers) {
  const person = await parts.who.person(headers);
  const session = parts.cookie.read(headers);
  return person && session ? { person, session } : null;
}

export function createOpenIdDoor(companies: readonly OpenId[], options: {
  store?: OpenIdStore; fetch?: Fetch; clock?: () => number; registration?: () => boolean;
} = {}) {
  const { clock = Date.now, registration = () => isOpen("registration") } = options;
  const client = createOpenIdClient(options);
  const find = (name: string) => companies.find(company => company.name === name);
  const storeOf = (query: Query) => options.store ?? createPostgresOpenIdStore(query);
  const returnTo = ({ origin }: { origin: string }, { name }: OpenId) => `${origin}/api/account/openid/${name}/callback`;

  async function tooMany(parts: Accounts, { headers }: Request, step: string) {
    const from = parts.address(headers);
    return from !== undefined && await storeOf(parts.guest).throttle(`from:openid-${step}:${digest(from)}`,
      limits.addressAttempts, limits.windowMs, clock()) !== undefined;
  }

  function failedAt({ name }: OpenId, error: unknown) {
    const { code, cause, name: kind } = (error ?? {}) as { code?: unknown; cause?: { code?: unknown }; name?: unknown };
    console.error(`Sign-in with ${name} failed:`, code ?? cause?.code ?? kind);
  }

  // The browser forgets the session it had, so the server must not keep it open.
  async function endEarlier(parts: Accounts, headers: Headers) {
    const earlier = parts.cookie.read(headers);
    try {
      if (earlier) await parts.authFor(headers).signOut(earlier);
    } catch {
      console.error("The earlier session of a browser could not be ended");
    }
  }

  /** The ticket and the address from the cookie, with what the database knows about them. */
  async function waitingFor(parts: Accounts, headers: Headers) {
    const [ticket, encoded] = openIdCookie(parts.origin).read(headers)?.split(".") ?? [];
    if (!ticket || !encoded) return null;
    const email = Buffer.from(encoded, "base64url").toString("utf8");
    const row = await storeOf(parts.guest).waiting(digest(ticket), clock());
    return row && row.emailKey === digest(email) ? { ...row, ticket, email } : null;
  }

  return {
    /** POST from our own button, with ?next=. Sends the browser to the company. */
    async start(parts: Accounts, request: Request, name: string): Promise<Response> {
      const company = find(name);
      if (!company) return refuse(404, "missing");
      const next = pageAfter(new URL(request.url).searchParams.get("next"));
      if (await tooMany(parts, request, "start")) return back(company.name, "wait", next);
      const secret = token();
      try {
        const address = await client.address(company, returnTo(parts, company), secret);
        const time = clock();
        await storeOf(parts.guest).ask(digest(fromSecret(secret, "state")), company.name, next, time + openIdLimits.askMs, time);
        return goTo(address, openIdCookie(parts.origin).write(secret));
      } catch (error) {
        failedAt(company, error);
        return back(company.name, "failed", next);
      }
    },

    /**
     * Apple answers with a POST from its own page, and a browser sends no Lax cookie with that. So this only turns
     * it into the GET below. It reads no cookie and changes nothing, which is why any site may send it.
     */
    async forward({ origin }: { origin: string }, request: Request, name: string): Promise<Response> {
      const company = find(name);
      if (!company) return refuse(404, "missing");
      if (request.headers.get("host") !== new URL(origin).host) return refuse(403, "denied");
      const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
      if (type !== "application/x-www-form-urlencoded") return refuse(415, "not_form");
      const text = await limitedText(request.body, 16_384);
      if (text === null) return refuse(413, "too_large");
      const sent = new URLSearchParams(text);
      // The token beside the code and the name are left out: nobody has signed the name.
      const kept = ["state", "code", "error", "iss"].flatMap(key => {
        const value = sent.get(key);
        return value !== null && value.length <= 2048 ? [[key, value]] : [];
      });
      return goTo(`/api/account/openid/${company.name}/callback?` + new URLSearchParams(kept));
    },

    /** GET. The person comes back from the company. */
    async callback(parts: Accounts, request: Request, name: string): Promise<Response> {
      const company = find(name);
      if (!company) return refuse(404, "missing");
      const { headers } = request;
      const search = new URL(request.url).searchParams;
      const cookie = openIdCookie(parts.origin);
      const secret = cookie.read(headers);
      if (await tooMany(parts, request, "back")) return back(company.name, "wait");
      // An answer for another browser leaves this one's cookie and the other's state alone.
      const state = search.get("state");
      if (!secret || secret.includes(".") || !state || !same(state, fromSecret(secret, "state")))
        return back(company.name, "again");
      const store = storeOf(parts.guest);
      let next = "/";
      try {
        const asked = await store.take(digest(state), company.name, clock());
        if (asked === undefined) return back(company.name, "again", "/", cookie.write(null));
        next = pageAfter(asked);
        const iss = search.get("iss");
        if (iss !== null && !issuedBy(company, iss)) throw problem("issuer");
        const error = search.get("error"), code = search.get("code");
        if (error === "access_denied" || error === "user_cancelled_authorize")
          return back(company.name, "cancelled", next, cookie.write(null));
        if (error !== null || !code) throw problem("no_code");

        const { subject, email } = await client.trade(company, returnTo(parts, company), secret, code);
        const session = token(), ticket = token(), time = clock();
        const { outcome, accountId } = await store.signIn({
          company: company.name, subject: digest(company.name + ":" + subject), emailKey: email ? digest(email) : null,
          open: registration(), next, device: deviceOf(headers), time,
          // No password leads to random bytes. The person can set one with "forgot password".
          id: randomUUID(), salt: randomBytes(16), hash: randomBytes(64), address: email || null,
          session: digest(session), sessionEnds: time + limits.sessionMs,
          ticket: digest(ticket), ticketEnds: time + openIdLimits.joinMs,
        });
        if (outcome === "join")
          return back(company.name, "join", next, cookie.write(ticket + "." + Buffer.from(email).toString("base64url")));
        if (outcome !== "done" && outcome !== "code") return back(company.name, outcome, next, cookie.write(null));
        if (outcome === "done" && accountId && email) await parts.keepEmail(accountId, email);
        await endEarlier(parts, headers);
        const cookies = [parts.cookie.write(session), cookie.write(null)];
        return outcome === "code" ? back(company.name, "code", next, ...cookies) : goTo(next, ...cookies);
      } catch (error) {
        failedAt(company, error);
        return back(company.name, "failed", next, cookie.write(null));
      }
    },

    /**
     * GET. For whom the page asks the password. `recovery`: "forgot password" works here, as in registration.ts. It is
     * the only way on for a person whose account was made by the other company and never had a password. That the
     * account has none is not said: the company may vouch for somebody who is not its owner.
     */
    async waiting(parts: Accounts, { headers }: Request): Promise<Response> {
      const found = await waitingFor(parts, headers);
      if (!found) return refuse(409, "expired");
      const { company, email, next } = found;
      return answer({ company, email, next, recovery: registration() && parts.mail !== null });
    },

    /** POST { password }. The account's own password joins it with the company's subject. */
    async join(parts: Accounts, request: Request): Promise<Response> {
      const { headers } = request;
      const input = await readTexts(request, ["password"]);
      if (input instanceof Response) return input;
      const found = await waitingFor(parts, headers);
      if (!found) return refuse(409, "expired");
      const auth = parts.authFor(headers);
      // The same limits, history and second step as any other sign-in.
      const login = await auth.signIn(found.email, input.password, parts.address(headers), parts.device.read(headers) ?? undefined);
      if (!login.ok) return refused(login);
      // Before joining, because that sends a mail. While a code is still asked, nobody is signed in.
      const signedIn = await auth.resolve(login.session);
      if (signedIn) await parts.keepEmail(signedIn.accountId, found.email);
      const time = clock();
      const outcome = await storeOf(parts.guest).join(digest(found.ticket), digest(login.session), time + securityLimits.codeMs, time);
      if (outcome === "missing") {
        await auth.signOut(login.session);
        return refuse(409, "expired");
      }
      await endEarlier(parts, headers);
      const response = answer({ next: outcome }, 200, { "Set-Cookie": parts.cookie.write(login.session) });
      response.headers.append("Set-Cookie", parts.device.write(login.device));
      response.headers.append("Set-Cookie", openIdCookie(parts.origin).write(null));
      return response;
    },

    /** GET. The companies that open the signed-in person's account. */
    async links(parts: Accounts, { headers }: Request): Promise<Response> {
      const asker = await askerOf(parts, headers);
      if (!asker) return signedOut();
      try {
        const links = await storeOf(asker.person.query).links(digest(asker.session), clock());
        return links ? answer({ links }) : signedOut();
      } catch (error) {
        // The database asks for the permission.
        if ((error as { code?: unknown } | null)?.code === "42501") return refuse(403, "denied");
        throw error;
      }
    },

    /** POST { company, password }. Also for a company whose settings are gone from this server. */
    async unlink(parts: Accounts, request: Request): Promise<Response> {
      const { headers } = request;
      const asker = await askerOf(parts, headers);
      if (!asker) return signedOut();
      const input = await readTexts(request, ["company", "password"]);
      if (input instanceof Response) return input;
      const { company, password } = input;
      if (company !== "google" && company !== "apple") return refuse(400, "invalid", { fields: { company: "invalid" } });
      const { person, session } = asker;
      const removed = await parts.security.withPassword(person, session, { password, step: "company-unlink" },
        { device: deviceOf(headers), from: parts.address(headers) },
        query => storeOf(query).unlink(digest(session), company, clock()));
      return removed.ok ? answer({ next: "done" }) : notRemoved(removed);
    },
  };
}

let door: ReturnType<typeof createOpenIdDoor> | undefined;

/** For the routes: the companies from the settings of this server, read once. */
export const openId = () => door ??= createOpenIdDoor(readIntegrations(process.env).signIn);
