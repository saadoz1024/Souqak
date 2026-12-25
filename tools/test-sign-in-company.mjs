// TEST ONLY. A small company that people sign in with, in place of Google and Apple: OpenID Connect with discovery,
// keys, a sign-in page and tokens. The page has a button for every answer that Souqak must refuse.
// Whoever opens it can be anybody. Without PORT it listens on this computer only.
//
//   node tools/test-sign-in-company.mjs
//
//   PORT                              where it listens, then on every address of its container. Without it 127.0.0.1:4100
//   ADDRESS                           under which browser and app reach it. Without it http://127.0.0.1:<port>. Browsers
//                                     ignore the port when they compare sites: beside an app on 127.0.0.1 it must be
//                                     http://localhost:<port> to be another site, as Google and Apple are
//   SOUQAK_ORIGIN                     the only app that people are sent back to. Without it http://127.0.0.1:3000
//   SOUQAK_OIDC_GOOGLE_CLIENT_ID, SOUQAK_OIDC_GOOGLE_CLIENT_SECRET, and the same with APPLE
//                                     the same texts as in the app. A company without both is not there
//
// One server plays two companies, and app and browser reach it at the same address:
//   SOUQAK_OIDC_GOOGLE_ISSUER=<address>/google                 answers with a redirect, signs with RS256
//   SOUQAK_OIDC_APPLE_ISSUER=<address>/apple                   answers with a POST like Apple, signs with ES256
//                                                              (Apple itself uses RS256: so both are tried)
import { createHash, generateKeyPairSync, randomBytes, sign, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

/** The buttons. Every one except the first and the last must be refused. */
export const answers = {
  right: "Sign in",
  "wrong-nonce": "Wrong nonce",
  "wrong-audience": "Wrong audience",
  "wrong-issuer": "Wrong issuer",
  "wrong-key": "Signed with another key",
  "no-signature": "Not signed (alg none)",
  expired: "Expired token",
  "wrong-state": "Wrong state",
  "wrong-code": "Wrong code",
  cancelled: "Cancel",
};

const codeMs = 60_000;
const text = value => String(value ?? "").replace(/[&<>"']/g, sign => `&#${sign.charCodeAt(0)};`);
const same = (a, b) => timingSafeEqual(...[a, b].map(value => createHash("sha256").update(String(value ?? "")).digest()));
const part = value => Buffer.from(JSON.stringify(value)).toString("base64url");

function makeKey(alg) {
  const make = () => alg === "RS256" ? generateKeyPairSync("rsa", { modulusLength: 2048 })
    : generateKeyPairSync("ec", { namedCurve: "P-256" });
  const { publicKey, privateKey } = make();
  const kid = randomBytes(8).toString("hex");
  return { alg, kid, privateKey, stranger: make().privateKey, jwk: { ...publicKey.export({ format: "jwk" }), kid, alg, use: "sig" } };
}

/** Invented, for tests. */
export const testClients = {
  google: { id: "souqak-google-test", secret: "invented-google-secret" },
  apple: { id: "souqak-apple-test", secret: "invented-apple-secret" },
};

export async function startSignInCompany({
  port = 0, host = "127.0.0.1", address, app = "http://127.0.0.1:3000", clients = testClients, clock = Date.now,
} = {}) {
  const companies = { google: makeKey("RS256"), apple: makeKey("ES256") };
  const codes = new Map();
  let base;

  function idToken(name, { alg, kid, privateKey, stranger }, { nonce, answer, subject, email, verified }) {
    const now = Math.floor(clock() / 1000);
    const issued = answer === "expired" ? now - 7200 : now;
    const claims = {
      iss: answer === "wrong-issuer" ? base + "/somebody-else" : `${base}/${name}`,
      aud: answer === "wrong-audience" ? "another-app" : clients[name].id,
      sub: subject, iat: issued, exp: issued + 3600,
      nonce: answer === "wrong-nonce" ? randomBytes(32).toString("hex") : nonce,
      // Apple writes it as a text.
      ...(email && { email, email_verified: name === "apple" ? String(verified) : verified }),
    };
    if (answer === "no-signature") return `${part({ alg: "none", kid })}.${part(claims)}.`;
    const signed = `${part({ alg, kid, typ: "JWT" })}.${part(claims)}`;
    const key = answer === "wrong-key" ? stranger : privateKey;
    return `${signed}.${sign("sha256", Buffer.from(signed), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
  }

  /** What is wrong with the app's question, or undefined. */
  function wrongQuestion(name, q) {
    if (q.get("client_id") !== clients[name].id) return "client_id";
    if (q.get("redirect_uri") !== `${app}/api/account/openid/${name}/callback`) return "redirect_uri";
    if (q.get("response_type") !== "code") return "response_type";
    if (!(q.get("scope") ?? "").split(" ").includes("openid")) return "scope";
    if (!q.get("state") || !q.get("nonce")) return "state or nonce";
    if (q.get("code_challenge_method") !== "S256" || !/^[\w-]{43}$/.test(q.get("code_challenge") ?? "")) return "code_challenge";
    if (name === "apple" && q.get("response_mode") !== "form_post") return "response_mode";
    return undefined;
  }

  const html = (title, body) => `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>${title}</title>
<style>body{font:16px/1.5 system-ui;max-width:30rem;margin:2rem auto;padding:0 1rem}label,input,button{display:block;box-sizing:border-box}
input:not([type=checkbox]),button{width:100%;padding:.6rem;margin:.25rem 0 1rem;font:inherit}button{margin:.4rem 0}
input[type=checkbox]{display:inline}b{color:#a00}</style><h1>${title}</h1><p><b>TEST.</b> Not a real company. Use invented people only.</p>${body}</html>`;

  const signInPage = (name, q) => html(`Test sign-in company (${name})`, `<form method="post" action="${base}/${name}/decide">
${[...q].map(([key, value]) => `<input type="hidden" name="${text(key)}" value="${text(value)}">`).join("\n")}
<label>Subject: who the person is at the company<input name="subject" value="person-1" required></label>
<label>Email<input name="email" type="email" value="person-1@example.invalid"></label>
<label><input name="verified" type="checkbox" value="1" checked> The company has checked the email</label>
${Object.entries(answers).map(([key, label]) => `<button name="answer" value="${key}">${label}</button>`).join("\n")}</form>`);

  function decide(name, form) {
    const problem = wrongQuestion(name, form);
    if (problem) return { status: 400, body: html("Wrong question", `<p>${problem}</p>`) };
    const answer = form.get("answer");
    if (!Object.hasOwn(answers, answer)) return { status: 400, body: html("Wrong answer", "") };
    const sent = new URLSearchParams({ state: answer === "wrong-state" ? randomBytes(32).toString("hex") : form.get("state") });
    if (answer === "cancelled") sent.set("error", name === "apple" ? "user_cancelled_authorize" : "access_denied");
    else {
      const code = randomBytes(24).toString("base64url");
      codes.set(code, { name, ends: clock() + codeMs, redirect: form.get("redirect_uri"), challenge: form.get("code_challenge"),
        nonce: form.get("nonce"), answer, subject: form.get("subject"), email: form.get("email"), verified: form.get("verified") === "1" });
      sent.set("code", answer === "wrong-code" ? "invented" : code);
    }
    if (name === "google") {
      sent.set("iss", `${base}/${name}`);
      return { status: 303, location: `${form.get("redirect_uri")}?${sent}` };
    }
    // The browser sends it from this page, as with Apple.
    return { status: 200, body: html("Back to Souqak", `<form id="f" method="post" action="${text(form.get("redirect_uri"))}">
${[...sent].map(([key, value]) => `<input type="hidden" name="${key}" value="${text(value)}">`).join("\n")}
<button>Go on</button></form><script>document.getElementById("f").submit()</script>`) };
  }

  function trade(name, form) {
    const refuse = (status, error) => ({ status, json: { error } });
    if (!same(form.get("client_id"), clients[name].id) || !same(form.get("client_secret"), clients[name].secret)) return refuse(401, "invalid_client");
    if (form.get("grant_type") !== "authorization_code") return refuse(400, "unsupported_grant_type");
    const found = codes.get(form.get("code"));
    // Used up by the first try, right or wrong.
    codes.delete(form.get("code"));
    const challenge = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
    if (!found || found.name !== name || found.ends <= clock() || found.redirect !== form.get("redirect_uri")
      || found.challenge !== challenge) return refuse(400, "invalid_grant");
    return { status: 200, json: { access_token: "not-used", token_type: "Bearer", expires_in: 3600,
      id_token: idToken(name, companies[name], found) } };
  }

  async function readForm(request) {
    let body = "";
    for await (const chunk of request.setEncoding("utf8")) if ((body += chunk).length > 65_536) throw Error("Too long");
    return new URLSearchParams(body);
  }

  async function answerTo(request) {
    const { pathname, searchParams } = new URL(request.url, "http://here.invalid");
    if (pathname === "/health") return { status: 200, json: { ok: true } };
    const [, name, step] = /^\/(google|apple)\/(.+)$/.exec(pathname) ?? [];
    if (!name || !clients[name]) return { status: 404, json: { error: "missing" } };
    if (request.method === "GET" && step === ".well-known/openid-configuration") {
      const issuer = `${base}/${name}`;
      return { status: 200, json: { issuer, authorization_endpoint: `${base}/${name}/authorize`, token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/keys`, response_types_supported: ["code"], subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: [companies[name].alg], code_challenge_methods_supported: ["S256"] } };
    }
    if (request.method === "GET" && step === "keys") return { status: 200, json: { keys: [companies[name].jwk] } };
    if (request.method === "GET" && step === "authorize") {
      const problem = wrongQuestion(name, searchParams);
      return problem ? { status: 400, body: html("Wrong question", `<p>${problem}</p>`) }
        : { status: 200, body: signInPage(name, searchParams) };
    }
    if (request.method === "POST" && step === "decide") return decide(name, await readForm(request));
    if (request.method === "POST" && step === "token") return trade(name, await readForm(request));
    return { status: 404, json: { error: "missing" } };
  }

  // An idle connection stays open. Node closes it after some seconds, and on a full computer that met the next request.
  const server = createServer({ keepAliveTimeout: 0 }, async (request, response) => {
    let result;
    try { result = await answerTo(request); } catch { result = { status: 400, json: { error: "invalid_request" } }; }
    const { status, json, body = "", location } = result;
    response.writeHead(status, { "Cache-Control": "no-store", ...(location && { Location: location }),
      "Content-Type": json ? "application/json" : "text/html; charset=utf-8" });
    response.end(json ? JSON.stringify(json) : body);
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(port, host, resolve));
  base = address ?? `http://127.0.0.1:${server.address().port}`;
  return {
    url: base,
    /** New keys, as a real company makes them now and then. */
    changeKeys() { companies.google = makeKey("RS256"); companies.apple = makeKey("ES256"); },
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { env } = process;
  const client = name => {
    const [id, secret] = ["ID", "SECRET"].map(last => env[`SOUQAK_OIDC_${name}_CLIENT_${last}`]);
    return id && secret ? { id, secret } : undefined;
  };
  const company = await startSignInCompany({
    port: Number(env.PORT || 4100), host: env.PORT ? "0.0.0.0" : "127.0.0.1", address: env.ADDRESS || undefined,
    app: env.SOUQAK_ORIGIN || undefined,
    clients: { google: client("GOOGLE"), apple: client("APPLE") },
  });
  console.log(`TEST sign-in company: ${company.url}`);
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => void company.close().then(() => process.exit(0)));
}
