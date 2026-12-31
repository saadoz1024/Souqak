import assert from "node:assert/strict";
import { STATUS_CODES } from "node:http";

/** A scenario may allow a particular network failure. Page errors and other console messages stay in the runner's ledger. */
export function trackRefusals(at) {
  const { context, page, errors } = at, expected = [];
  // The runner checks this ledger after the context closes.
  context.on("page", opened => {
    opened.on("pageerror", error => errors.push(error.message));
    opened.on("console", entry => {
      if (entry.type() === "error") errors.push(entry.text());
    });
  });
  const response = reply => {
    const request = reply.request();
    const rule = expected.find(rule => rule.outcome === reply.status() && rule.url === request.url());
    if (!rule) return;
    rule.results.push(request.method() === rule.method && reply.json().then(body => body?.error === rule.code, () => false));
  };
  const failed = request => {
    const rule = expected.find(rule => rule.outcome === request.failure()?.errorText && rule.url === request.url());
    if (rule) rule.results.push(request.method() === rule.method);
  };
  const consoleEntry = entry => {
    if (entry.type() !== "error") return;
    const rule = expected.find(rule => rule.url === entry.location().url && rule.message === entry.text());
    if (rule) rule.indices.push(errors.length - 1);
  };
  page.on("response", response);
  page.on("requestfailed", failed);
  page.on("console", consoleEntry);
  return {
    allow(method, url, outcome, code, { count = 1, optional = 0 } = {}) {
      const message = "Failed to load resource: " + (typeof outcome === "number"
        ? `the server responded with a status of ${outcome} (${STATUS_CODES[outcome]})` : outcome);
      assert.ok(!expected.some(rule => rule.url === url && rule.message === message), "duplicate expected browser refusal");
      expected.push({ method, url, outcome, code, count, optional, message, results: [], indices: [] });
    },
    async finish() {
      page.off("response", response);
      page.off("requestfailed", failed);
      page.off("console", consoleEntry);
      const consumed = [];
      for (const { url, message, results, indices, count, optional } of expected) {
        const verified = await Promise.all(results);
        assert.ok(verified.every(Boolean), `unexpected refusal response for ${url}`);
        assert.ok(verified.length >= count && verified.length <= count + optional,
          `expected ${count} refusal observations (+${optional} optional) for ${url}, saw ${verified.length}`);
        assert.ok(indices.length <= verified.length, `unmatched console error for ${url}`);
        for (const index of indices) {
          assert.equal(errors[index], message);
          consumed.push(index);
        }
      }
      for (const index of consumed.sort((left, right) => right - left)) errors.splice(index, 1);
      return at;
    },
  };
}
