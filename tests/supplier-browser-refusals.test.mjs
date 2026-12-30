import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { trackRefusals } from "../tools/checks/supplier-browser-refusals.mjs";

const url = "http://127.0.0.1:3000/api/supplier/manufacturing/demo/access";
const forbidden = "Failed to load resource: the server responded with a status of 403 (Forbidden)";
const disconnected = "Failed to load resource: net::ERR_INTERNET_DISCONNECTED";

function ledger() {
  const context = new EventEmitter(), page = new EventEmitter(), errors = [];
  page.on("console", entry => { if (entry.type() === "error") errors.push(entry.text()); });
  page.on("pageerror", error => errors.push(error.message));
  const tracked = trackRefusals({ context, page, errors });
  return {
    ...tracked, context, errors,
    console: (message, address = url) => page.emit("console", { type: () => "error", text: () => message, location: () => ({ url: address }) }),
    pageError: message => page.emit("pageerror", new Error(message)),
    response: (code, method = "GET") => page.emit("response", {
      request: () => ({ url: () => url, method: () => method }), status: () => 403, json: async () => ({ error: await code }),
    }),
    failure: (method = "GET") => page.emit("requestfailed", {
      url: () => url, method: () => method, failure: () => ({ errorText: "net::ERR_INTERNET_DISCONNECTED" }),
    }),
  };
}

test("only verified console refusals are removed, even alongside an identical page error", async () => {
  const at = ledger();
  at.allow("GET", url, 403, "denied");
  at.allow("GET", url, "net::ERR_INTERNET_DISCONNECTED");
  at.pageError(forbidden);
  at.console(forbidden, url + "?different=1");
  at.console("Unexpected application error");
  at.console(forbidden);
  at.response("denied");
  at.failure();
  at.console(disconnected);
  assert.deepEqual((await at.finish()).errors, [forbidden, forbidden, "Unexpected application error"]);
});

test("a wrong method, wrong response code, or extra matching error remains a failure", async () => {
  const wrongMethod = ledger();
  const wrongCode = ledger();
  const extra = ledger();
  for (const at of [wrongMethod, wrongCode, extra]) {
    at.allow("GET", url, 403, "denied");
    at.console(forbidden);
  }
  wrongMethod.response("denied", "POST");
  wrongCode.response("own");
  extra.response("denied");
  extra.console(forbidden);
  await assert.rejects(wrongMethod.finish(), /unexpected refusal response/);
  await assert.rejects(wrongCode.finish(), /unexpected refusal response/);
  await assert.rejects(extra.finish(), /unmatched console error/);
  assert.deepEqual([wrongMethod.errors, wrongCode.errors, extra.errors], [[forbidden], [forbidden], [forbidden, forbidden]]);
});

test("an allowed GET cannot account for a POST console entry with the same HTTP or network outcome", async () => {
  const http = ledger(), network = ledger();
  http.allow("GET", url, 403, "denied");
  http.response("denied");
  http.response("denied", "POST");
  http.console(forbidden);
  network.allow("GET", url, "net::ERR_INTERNET_DISCONNECTED");
  network.failure();
  network.failure("POST");
  network.console(disconnected);
  await assert.rejects(http.finish(), /unexpected refusal response/);
  await assert.rejects(network.finish(), /unexpected refusal response/);
  assert.deepEqual([http.errors, network.errors], [[forbidden], [disconnected]]);
});

test("a required offline outcome must be observed, even with no console errors", async () => {
  const at = ledger();
  at.allow("GET", url, "net::ERR_INTERNET_DISCONNECTED");
  await assert.rejects(at.finish(), /saw 0/);

  const optional = ledger();
  optional.allow("GET", url, "net::ERR_INTERNET_DISCONNECTED", undefined, { count: 0, optional: 1 });
  assert.deepEqual((await optional.finish()).errors, []);
});

test("new pages and popups retain their own page and console errors", async () => {
  const at = ledger(), opened = new EventEmitter(), popup = new EventEmitter();
  at.context.emit("page", opened);
  at.context.emit("page", popup);
  at.allow("GET", url, 403, "denied");
  at.response("denied");
  opened.emit("pageerror", new Error("secondary page crashed"));
  popup.emit("console", { type: () => "error", text: () => forbidden });
  assert.deepEqual((await at.finish()).errors, ["secondary page crashed", forbidden]);
});

test("the returned ledger retains popup errors during response verification and context teardown", async () => {
  const at = ledger(), popup = new EventEmitter();
  let resolveBody;
  const body = new Promise(resolve => { resolveBody = resolve; });
  at.context.emit("page", popup);
  at.allow("GET", url, 403, "denied");
  at.response(body);
  const finishing = at.finish();
  popup.emit("pageerror", new Error("error during verification"));
  resolveBody("denied");
  const result = await finishing;
  const latePopup = new EventEmitter();
  at.context.emit("page", latePopup);
  latePopup.emit("pageerror", new Error("error during teardown"));
  assert.deepEqual(result.errors, ["error during verification", "error during teardown"]);
});
