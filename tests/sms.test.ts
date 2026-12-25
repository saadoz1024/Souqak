import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { inspect } from "node:util";
import { phoneCodeSms, testSms } from "../lib/server/sms.ts";

const phone = "+966500000012";

/** A Mailpit in this process. Status 0 never answers. */
async function fakeMailpit(t: TestContext, status = 200) {
  const got: { path: string; body: any }[] = [];
  const server = createServer((request, response) => {
    let text = "";
    request.on("data", chunk => { text += chunk; }).on("end", () => {
      got.push({ path: `${request.method} ${request.url}`, body: JSON.parse(text) });
      if (status) response.writeHead(status).end('{"ID":"1"}');
    });
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return { got, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

const home = "http://127.0.0.1:3000"; // Where the app is served.

test("the test version shows an SMS in Mailpit and logs nothing", async t => {
  const { got, url } = await fakeMailpit(t);
  const lines: unknown[] = [];
  for (const name of ["log", "info", "warn", "error"] as const) t.mock.method(console, name, (...parts: unknown[]) => { lines.push(parts); });
  await phoneCodeSms(testSms({ url }, home))(phone, "004321");
  assert.equal(got.length, 1);
  assert.equal(got[0]!.path, "POST /api/v1/send");
  assert.deepEqual(got[0]!.body.To, [{ Email: "966500000012@sms.souqak.invalid" }]);
  assert.equal(got[0]!.body.Subject, "SMS " + phone);
  assert.match(got[0]!.body.Text, /Your Souqak code: 004321$/);
  assert.deepEqual(lines, []);
});

test("a failure says whether another try is safe, and nothing private", async t => {
  const fails = (url: string, code: string, outcome: string, to = phone) =>
    assert.rejects(testSms({ url }, home, 200).send(to, "The code 004321"), (error: Error & { code: string; outcome: string }) => {
      assert.deepEqual([error.code, error.outcome], [code, outcome]);
      assert.doesNotMatch(inspect(error, { depth: 9, showHidden: true }), /5000000|004321|127\.0\.0\.1/);
      return true;
    });
  await fails((await fakeMailpit(t, 500)).url, "SMS_500", "later");
  await fails((await fakeMailpit(t, 400)).url, "SMS_400", "refused");
  await fails((await fakeMailpit(t, 0)).url, "SMS_FAILED", "unanswered");
  const open = await fakeMailpit(t);
  await fails(open.url, "SMS_PHONE", "refused", "0500000012");
  assert.deepEqual(open.got, []);
  await fails("http://127.0.0.1:1", "SMS_FAILED", "unanswered"); // fetch itself refuses this port
  const closed = createServer().listen(0, "127.0.0.1");
  await once(closed, "listening");
  const { port } = closed.address() as AddressInfo;
  await new Promise(resolve => closed.close(resolve));
  await fails(`http://127.0.0.1:${port}`, "SMS_ECONNREFUSED", "later");
});

test("only a Mailpit nearby is taken, because the texts hold codes", () => {
  for (const url of ["http://mailpit:8025", "http://localhost:18025/", "http://127.0.0.1:18025", "http://[::1]:18025"]) testSms({ url }, home);
  for (const url of ["mailpit", "https://mailpit:8025", "http://sms.example.com", "http://[2001:db8::1]:8025",
    "http://robot:s3cret@mailpit:8025", "http://mailpit:8025/other", "http://127.example.com"])
    assert.throws(() => testSms({ url }, home), (error: Error & { code: string }) => {
      assert.equal(error.code, "SOUQAK_SMS_URL");
      assert.doesNotMatch(error.message, /example|s3cret|2001|other/);
      return true;
    }, url);
});

test("a public app cannot start with the test version", () => {
  const url = "http://mailpit:8025";
  for (const origin of ["http://localhost:3000", home, "http://[::1]:3000"]) testSms({ url }, origin);
  for (const origin of [undefined, "", "https://souqak.example.com", "http://192.168.1.4:3000", "https://127.example.com",
    "http://[2001:db8::1]:3000", "http://office-pc:3000", "https://office-pc"]) {
    assert.throws(() => testSms({ url }, origin), { code: "SOUQAK_SMS" }, origin);
  }
});
