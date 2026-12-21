import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createAuth, limits, type Auth } from "../server/auth.ts";
import { isLocalShopperEnabled } from "../server/local-shopper-authority.ts";
import { renderCustomerTest, type Flow, type Notice } from "./view.ts";

const authority = "127.0.0.1:4372";
const origin = "http://" + authority;
const page = "/customer/test";
const api = "/api/customer-test/";
const shopperPath = /^\/api\/local-shopper\/(?:orders(?:\/[A-Za-z0-9_-]{1,80})?|checkout-outcome\/[A-Za-z0-9_-]{1,80})$/;
const contextCookie = "souqak_customer_test_context";
const sessionCookie = "souqak_customer_test_session";
const contextMs = 24 * 60 * 60 * 1000;
const bodyLimit = 4096;
const hosted = ["RENDER", "RENDER_SERVICE_ID", "VERCEL", "VERCEL_ENV", "NETLIFY", "CF_PAGES", "CI", "K_SERVICE", "FLY_APP_NAME", "RAILWAY_ENVIRONMENT", "DYNO", "WEBSITE_SITE_NAME", "AWS_LAMBDA_FUNCTION_NAME"];
const nextForwarding: Record<string, readonly string[]> = {
  "x-forwarded-host": [authority],
  "x-forwarded-port": ["4372"],
  "x-forwarded-proto": ["http"],
  "x-forwarded-for": ["127.0.0.1", "::ffff:127.0.0.1"],
};

const stages = {
  "choose-customer": "welcome",
  "back": "register",
  "register": "register",
  "open-inbox": "confirm",
  "confirm": "confirm",
  "open-sign-in": "complete",
  "sign-in": "signIn",
  "open-recovery": ["welcome", "signIn", "account"],
  "request-recovery": ["recoveryRequest", "recovery"],
  "open-recovery-inbox": "recovery",
  "reset-password": "recovery",
  "leave-recovery": ["recoveryRequest", "recovery"],
  "recovery-sign-in": "recoveryComplete",
  "review-sign-out": "account",
  "cancel-sign-out": "signOut",
  "sign-out": "signOut",
} as const;

type Action = keyof typeof stages;
type Environment = Readonly<Record<string, string | undefined>>;
type Context = {
  csrf: string;
  email: string;
  expiresAt: number;
  flow: Flow;
  language: "en" | "ar";
  notice?: Notice;
  auth?: Auth;
  inbox?: Inbox;
  recoveryInbox?: Inbox;
  recoveryReturn?: "welcome" | "signIn" | "account";
  session?: { digest: string; generation: string };
};

type Inbox = { code: string; expiresAt: number; visible: boolean };

const opaque = /^[a-f0-9]{64}$/;
const cookiePair = /^[ \t]*[!#$%&'*+.^_`|~0-9A-Za-z-]+=(?:[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]*|"[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]*")[ \t]*$/;
const randomToken = () => randomBytes(32).toString("hex");
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export function isLocalCustomerTestEnabled(env: Environment) {
  return env.SOUQAK_LOCAL_CUSTOMER_TEST === "1" && !hosted.some(marker => env[marker]);
}

function localRequestBoundary(request: Request, url: URL, env: Environment) {
  if (!isLocalCustomerTestEnabled(env)
    || request.headers.get("host") !== authority || url.username || url.password
    || (url.origin !== origin && url.origin !== "http://localhost:4372")) return false;

  // Next fills these four fields from Host, the listener and the socket.
  for (const [name, value] of request.headers) {
    if (name.startsWith("x-forwarded-")) {
      if (!nextForwarding[name]?.includes(value)) return false;
    } else if (name === "forwarded" || name === "via" || name === "x-real-ip"
      || name.startsWith("cf-") || name.startsWith("x-vercel-") || name.startsWith("x-original-")
      || name === "x-rewrite-url") return false;
  }
  const requestOrigin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  return (requestOrigin === null || requestOrigin === origin)
    && (fetchSite === null || fetchSite === "same-origin" || fetchSite === "none");
}

function localRequest(request: Request, url: URL, env: Environment) {
  const referrer = request.headers.get("referer");
  return localRequestBoundary(request, url, env) && (referrer === null || referrer === origin + page);
}

function localShopperRequest(request: Request, url: URL, env: Environment) {
  if (request.method !== "GET" || !isLocalShopperEnabled(env) || !shopperPath.test(url.pathname)
    || url.href.includes("?") || url.href.includes("#") || !localRequestBoundary(request, url, env)) return false;
  const referringPage = origin + url.pathname.slice("/api".length);
  const referrer = request.headers.get("referer");
  return referrer === referringPage || referrer === referringPage + "?lang=ar" || referrer === referringPage + "?lang=en";
}

function cookieValue(request: Request, name: string) {
  const matches = (request.headers.get("cookie") ?? "").split(";")
    .map((pair) => pair.trim()).filter((pair) => pair.startsWith(name + "="));
  return matches.length === 1 ? matches[0].slice(name.length + 1) : "";
}

function setCookie(headers: Headers, name: string, value: string, maxAge: number) {
  headers.append("Set-Cookie", name + "=" + value
    + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + maxAge);
}

function loadContext(request: Request, contexts: Map<string, Context>, now: number) {
  const cookie = request.headers.get("cookie");
  // A comma can mark multiple Cookie fields coalesced by Headers.
  if (!cookie || !cookie.split(";").every((pair) => cookiePair.test(pair))) return;
  for (const [key, context] of contexts) {
    if (context.expiresAt > now) break;
    contexts.delete(key);
  }
  const token = cookieValue(request, contextCookie);
  return opaque.test(token) ? contexts.get(digest(token)) : undefined;
}

function resolveSession(context: Context | undefined, session: string) {
  if (!opaque.test(session) || context?.session?.digest !== digest(session)) return null;
  const principal = context.auth?.resolve(session);
  if (!principal) delete context.session;
  return principal ?? null;
}

function currentFlow(context: Context, signedIn: boolean, now: number) {
  if (context.inbox && context.inbox.expiresAt <= now) {
    delete context.inbox;
    context.flow = "register";
    context.notice = "expired";
  }
  if (context.recoveryInbox && context.recoveryInbox.expiresAt <= now) delete context.recoveryInbox;
  if (!signedIn && (context.flow === "account" || context.flow === "signOut")) {
    context.flow = "signIn";
    context.notice = "sessionEnded";
  }
  return context.flow;
}

async function readForm(request: Request) {
  const declaredLength = Number(request.headers.get("content-length"));
  if (declaredLength > bodyLimit) return null;
  const reader = request.body?.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let body = "";
  if (reader) {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > bodyLimit) {
          await reader.cancel();
          return null;
        }
        body += decoder.decode(value, { stream: true });
      }
      body += decoder.decode();
    } finally {
      reader.releaseLock();
    }
  }
  const form = new URLSearchParams(body);
  if (new Set(form.keys()).size !== form.size) throw new Error("Duplicate form field");
  return form;
}

function register(context: Context, form: URLSearchParams, clock: () => number) {
  const email = form.get("email");
  const password = form.get("password") ?? "";
  if (email !== context.email || password.length < 12 || password.length > 256 || !password.isWellFormed()) {
    context.notice = "registration";
    return;
  }
  context.auth ??= createAuth(clock, (recipient, purpose, code) => {
    if (recipient !== context.email) return;
    if (purpose === "confirmation") {
      context.inbox = { code, expiresAt: clock() + limits.confirmationMs, visible: false };
    } else {
      context.recoveryInbox = { code, expiresAt: clock() + limits.recoveryMs, visible: false };
    }
  });
  if (context.auth.register(email, password).ok && context.inbox) context.flow = "confirm";
  else context.notice = "registration";
}

function completeConfirmation(context: Context, form: URLSearchParams) {
  const code = form.get("code") ?? "";
  if (!context.auth?.confirm(code).ok) {
    context.notice = "confirmation";
    return;
  }
  delete context.inbox;
  context.flow = "complete";
}

function resetPassword(context: Context, form: URLSearchParams, headers: Headers) {
  const code = form.get("code") ?? "";
  const password = form.get("password") ?? "";
  if (password !== form.get("confirmation")) {
    context.notice = "passwordMismatch";
    return;
  }
  if (!context.auth?.reset(code, password).ok) {
    context.notice = "recoveryRejected";
    return;
  }
  delete context.recoveryInbox;
  delete context.recoveryReturn;
  delete context.session;
  context.csrf = randomToken();
  context.flow = "recoveryComplete";
  setCookie(headers, sessionCookie, "", 0);
}

function signIn(context: Context, form: URLSearchParams, headers: Headers, now: number) {
  const email = form.get("email") ?? context.email;
  const result = email === context.email && context.auth?.signIn(context.email, form.get("password") ?? "");
  if (!result || !result.ok) {
    context.notice = "signIn";
    return;
  }
  context.session = { digest: digest(result.session), generation: randomToken() };
  context.csrf = randomToken();
  context.flow = "account";
  const duration = Math.min(limits.sessionMs, context.expiresAt - now);
  setCookie(headers, sessionCookie, result.session, Math.ceil(duration / 1000));
}

function createCustomerTestAuthority(clock: () => number, env: Environment) {
  const contexts = new Map<string, Context>();

  function resolveCurrent(request: Request) {
    const context = loadContext(request, contexts, clock());
    const principal = resolveSession(context, cookieValue(request, sessionCookie));
    if (!context?.session || !principal) return null;
    return {
      accountId: principal.accountId,
      sessionGeneration: context.session.generation,
      expiresAt: Math.min(principal.expiresAt, context.expiresAt),
    };
  }

  function resolve(request: Request): Readonly<{ accountId: string; expiresAt: number }> | null {
    if (!localRequest(request, new URL(request.url), env)) return null;
    const current = resolveCurrent(request);
    return current ? { accountId: current.accountId, expiresAt: current.expiresAt } : null;
  }

  function resolveShopper(request: Request) {
    return localShopperRequest(request, new URL(request.url), env) ? resolveCurrent(request) : null;
  }

  async function handle(request: Request) {
    const url = new URL(request.url);
    const headers = new Headers({
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "Referrer-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    });
    const respond = (status: number, body: string | null) => new Response(body, { status, headers });
    if (url.search || !localRequest(request, url, env)) return respond(404, "Not found");

    const action = url.pathname.startsWith(api) ? url.pathname.slice(api.length) : "";
    const isPage = url.pathname === page;
    const isSession = action === "session";
    const isProfile = action === "profile";
    if (!isPage && !isSession && !isProfile && action !== "language" && !Object.hasOwn(stages, action)) {
      return respond(404, "Not found");
    }
    const expectedMethod = isPage || isSession || isProfile ? "GET" : "POST";
    if (request.method !== expectedMethod) {
      headers.set("Allow", expectedMethod);
      return respond(405, "Method not allowed");
    }
    if (expectedMethod === "POST" && (request.headers.get("origin") !== origin
      || request.headers.get("content-type")?.split(";")[0].trim() !== "application/x-www-form-urlencoded")) {
      return respond(403, "Request denied");
    }

    let form: URLSearchParams | null = null;
    if (expectedMethod === "POST") {
      if (!loadContext(request, contexts, clock())) return respond(403, "Request denied");
      try {
        form = await readForm(request);
      } catch {
        return respond(400, "Invalid form");
      }
      if (!form) return respond(413, "Form too large");
    }

    // The context and session may have expired or changed while the body streamed.
    const now = clock();
    let context = loadContext(request, contexts, now);
    const session = cookieValue(request, sessionCookie);
    const principal = resolveSession(context, session);
    if (!principal && (session || (request.headers.get("cookie") ?? "").split(";").some((pair) => pair.trim().startsWith(sessionCookie + "=")))) {
      setCookie(headers, sessionCookie, "", 0);
    }
    if (isProfile) {
      if (!context || !principal) return respond(401, "Sign in required");
      headers.set("Content-Type", "application/json; charset=utf-8");
      return respond(200, JSON.stringify({ email: context.email }));
    }
    if (isSession) {
      if (!context || !principal) return respond(401, "Sign in required");
      headers.set("Content-Type", "application/json; charset=utf-8");
      const expiresAt = Math.min(principal.expiresAt, context.expiresAt);
      return respond(200, JSON.stringify({ email: context.email, expiresAt }));
    }
    if (isPage) {
      if (!context) {
        if (contexts.size >= 128) return respond(503, "Customer test is full. Try again later.");
        const browserKey = randomToken();
        context = {
          csrf: randomToken(),
          email: "customer-" + randomBytes(8).toString("hex") + "@customer-test.invalid",
          expiresAt: now + contextMs, flow: "welcome", language: "en",
        };
        contexts.set(digest(browserKey), context);
        setCookie(headers, contextCookie, browserKey, contextMs / 1000);
      }
      currentFlow(context, !!principal, now);
      const { html, policy } = renderCustomerTest({
        flow: context.flow,
        notice: context.notice,
        language: context.language,
        csrf: context.csrf,
        email: context.email,
        inboxCode: context.inbox?.visible ? context.inbox.code : undefined,
        recoveryCode: context.recoveryInbox?.visible ? context.recoveryInbox.code : undefined,
      });
      headers.set("Content-Type", "text/html; charset=utf-8");
      headers.set("Content-Security-Policy", policy);
      return respond(200, html);
    }

    if (!context || !form) return respond(403, "Request denied");
    const csrf = form.get("csrf") ?? "";
    if (!opaque.test(csrf) || !timingSafeEqual(Buffer.from(csrf), Buffer.from(context.csrf))) {
      return respond(403, "Request denied");
    }

    const flow = currentFlow(context, !!principal, now);
    const expiredConfirmation = action === "confirm" && flow === "register" && context.notice === "expired";
    const allowedStage = stages[action as Action];
    const allowed = typeof allowedStage === "string" ? allowedStage === flow : allowedStage?.some((stage) => stage === flow);
    if (action !== "language" && !expiredConfirmation && !allowed) {
      return respond(403, "Request denied");
    }
    if (!expiredConfirmation && action !== "language") delete context.notice;
    switch (action) {
      case "language":
        context.language = context.language === "en" ? "ar" : "en";
        break;
      case "choose-customer":
        context.flow = "register";
        break;
      case "back":
        context.flow = "welcome";
        break;
      case "register":
        register(context, form, clock);
        break;
      case "open-inbox":
        if (context.inbox) context.inbox.visible = true;
        break;
      case "confirm":
        if (!expiredConfirmation) completeConfirmation(context, form);
        break;
      case "open-sign-in":
        context.flow = "signIn";
        break;
      case "sign-in":
        signIn(context, form, headers, now);
        break;
      case "open-recovery":
        context.recoveryReturn = flow === "account" || flow === "signIn" ? flow : "welcome";
        context.flow = "recoveryRequest";
        break;
      case "request-recovery":
        // The generated recipient comes from this browser's private context.
        context.auth?.requestRecovery(context.email);
        if (context.recoveryInbox) context.recoveryInbox.visible = false;
        context.flow = "recovery";
        break;
      case "open-recovery-inbox":
        if (context.recoveryInbox) context.recoveryInbox.visible = true;
        else context.notice = "recoveryInboxEmpty";
        break;
      case "reset-password":
        resetPassword(context, form, headers);
        break;
      case "leave-recovery":
        if (context.recoveryInbox) context.recoveryInbox.visible = false;
        context.flow = context.recoveryReturn ?? "welcome";
        delete context.recoveryReturn;
        break;
      case "recovery-sign-in":
        context.flow = "signIn";
        break;
      case "review-sign-out":
        context.flow = "signOut";
        break;
      case "cancel-sign-out":
        context.flow = "account";
        break;
      case "sign-out":
        if (!principal || form.get("intent") !== "confirm") return respond(403, "Request denied");
        context.auth?.signOut(session);
        delete context.session;
        context.csrf = randomToken();
        context.flow = "signIn";
        context.notice = "signedOut";
        setCookie(headers, sessionCookie, "", 0);
        break;
    }
    headers.set("Location", page);
    return respond(303, null);
  }

  return { handle, resolve, resolveShopper };
}

export function createCustomerTestHandler(clock: () => number, env: Environment) {
  return createCustomerTestAuthority(clock, env).handle;
}

// Next compiles the page and API as separate entries in the same Node process.
const runtime = globalThis as typeof globalThis & {
  souqakCustomerTestAuthority?: ReturnType<typeof createCustomerTestAuthority>;
};

function customerTestAuthority() {
  return runtime.souqakCustomerTestAuthority ??= createCustomerTestAuthority(Date.now, process.env);
}

export function customerTest(request: Request) {
  return customerTestAuthority().handle(request);
}

export function resolveLocalCustomer(request: Request): Readonly<{ accountId: string; expiresAt: number }> | null {
  return customerTestAuthority().resolve(request);
}

export function resolveLocalShopperCustomer(request: Request):
  Readonly<{ accountId: string; sessionGeneration: string; expiresAt: number }> | null {
  return customerTestAuthority().resolveShopper?.(request) ?? null;
}
