// Without the settings of Google and Apple, their addresses do not exist and the app never calls a company. A link
// from before is still seen and can be removed.
//   npm run build && node tools/app-local.mjs 3150 tools/checks/openid-unset.mjs
// Its own run, because a server reads these settings once. The other half is openid.mjs.
import assert from "node:assert/strict";

export default async function check({ origin, people, as }) {
  assert.deepEqual(Object.keys(process.env).filter(name => name.startsWith("SOUQAK_OIDC_")), [], "start this check without the settings");
  const ask = async (path, { form, ...how } = {}) => {
    const response = await fetch(`${origin}/api/account/openid/${path}`, { redirect: "manual", ...how, ...(form && { method: "POST", body: new URLSearchParams(form) }) });
    return [response.status, await response.json(), response.headers.getSetCookie()];
  };
  const missing = [404, { error: "missing" }, []], sent = { state: "x", code: "y" };
  for (const company of ["google", "apple", "facebook"]) {
    assert.deepEqual(await ask(company, { method: "POST", headers: { Origin: origin } }), missing);
    assert.deepEqual(await ask(`${company}/callback?state=x&code=y`), missing);
    assert.deepEqual(await ask(`${company}/callback`, { form: sent }), missing);
    console.log(`ok   ${company}: the button's address and the way back answer 404`);
  }
  // Without a ticket in the browser the last step has nothing to join, with or without the settings.
  const expired = [409, { error: "expired" }, []];
  assert.deepEqual(await ask("join"), expired);
  assert.deepEqual(await ask("join", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: '{"password":"x"}' }), expired);
  assert.equal((await as(null, "SELECT count(*)::int AS n FROM auth_private.openid_asks"))[0].n, 0);
  console.log("ok   joining: 409, and nothing is written");

  const { email, password, accountId } = people.shopper;
  await as(null, "INSERT INTO auth_private.openid_links (company, subject, account_id) VALUES ('google', $1, $2)", ["a".repeat(64), accountId]);
  const headers = { Origin: origin, "Content-Type": "application/json" };
  const entered = await fetch(origin + "/api/account/sign-in", { method: "POST", headers, body: JSON.stringify({ email, password }) });
  Object.assign(headers, { Cookie: entered.headers.getSetCookie().map(line => line.split(";")[0]).join("; "), "x-souqak-account": accountId });
  const companies = async () => (await ask("links", { headers }))[1].result.links.map(link => link.company);
  assert.deepEqual(await companies(), ["google"]);
  assert.equal((await ask("links", { method: "POST", headers, body: JSON.stringify({ company: "google", password }) }))[0], 200);
  assert.deepEqual(await companies(), []);
  console.log("ok   a link from before: seen, and removed with the password");
}
