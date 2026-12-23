// The page where a vendor sends the documents, on the embedded database, with the simulated storage.
// Run with: node --test tests/vendor-documents.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { POST as signIn } from "../app/api/account/sign-in/route.ts";
import { POST as again } from "../app/api/applications/again/route.ts";
import { GET as realBox, POST as realUpload } from "../app/api/files/mine/[purpose]/[[...record]]/route.ts";
import { POST as realApplication } from "../app/api/applications/[application]/route.ts";
import { decideApplication } from "../lib/server/staff.ts";
import { applyAgain, documentsScreen } from "../lib/server/vendor-documents.ts";
import { deleteDraft, readBox, saveDocuments, sendApplication, startAgain } from "../lib/vendor-documents.ts";
import { simulatedVirus } from "../lib/server/simulated-file-store.ts";
import { pdf } from "./file-samples.ts";
import { openTestPeople } from "./fixtures/test-people.mjs";
import { openTestUploads } from "./fixtures/test-uploads.mjs";
import { addApplicants, reasons } from "./fixtures/vendor-applicants.mjs";

const origin = "http://127.0.0.1:3000", host = "127.0.0.1:3000";
let made, added, uploads;
const cookies = new Map();
async function cookie(name) {
  if (!cookies.has(name)) {
    const { email, password } = made.people[name];
    const response = await signIn(new Request(origin + "/api/account/sign-in", { method: "POST",
      headers: { host, origin, "content-type": "application/json" }, body: JSON.stringify({ email, password }) }));
    cookies.set(name, response.headers.get("set-cookie").split(";")[0]);
  }
  return cookies.get(name);
}
const screen = async name => documentsScreen(new Headers({ host, cookie: await cookie(name) }));
/** Sends what the page sends, as the browser of this person. */
const browser = name => async (address, init) => {
  const request = new Request(origin + address, { ...init, headers: { ...init.headers, host, cookie: await cookie(name), ...(init.method !== "GET" && { origin }) } });
  return address === "/api/applications/again" ? again(request) : uploads.answer(request);
};
const put = async (name, file, content, key = randomUUID()) => {
  const response = await browser(name)("/api/files/mine/application-document", { method: "POST", body: content, duplex: "half",
    headers: { "x-file-name": encodeURIComponent(file), "x-upload-key": key, "content-length": String(content.length), "x-souqak-account": made.people[name].accountId } });
  return [response.status, await response.json()];
};
const id = name => made.people[name].accountId;

before(async () => { made = await openTestPeople({ origin }); added = await addApplicants(made); uploads = await openTestUploads(made); });
after(async () => { await uploads?.close(); await made?.close(); });

test("each state of the application gives its own page, to its own person", async () => {
  assert.deepEqual(await documentsScreen(new Headers({ host })), { kind: "signed_out" });
  assert.deepEqual(await screen("shopper"), { kind: "home" });
  assert.deepEqual(await screen("applicantApproved"), { kind: "home" });
  assert.deepEqual(await screen("applicantNew"), { kind: "unfinished" });
  assert.deepEqual(await screen("applicantChecking"), { kind: "sent" });
  assert.deepEqual(await screen("applicantRefused"), { kind: "refused", account: id("applicantRefused"), reason: reasons.refused });
  const [draft, more] = [await screen("applicantDraft"), await screen("applicantMore")];
  assert.deepEqual([draft.kind, draft.account, draft.application.reason], ["open", id("applicantDraft"), null]);
  assert.deepEqual([more.kind, more.application.reason], ["open", reasons.more]);
});

test("the real app takes no document while there is no storage", async () => {
  const { application } = await screen("applicantDraft"), at = record => ({ params: Promise.resolve({ purpose: "application-document", ...(record && { record: [record] }) }) });
  const headers = { host, cookie: await cookie("applicantDraft"), "x-souqak-account": id("applicantDraft") };
  const box = await realBox(new Request(origin + "/api/files/mine/application-document", { headers }), at());
  assert.equal((await box.json()).result.open, false);
  const sent = await realUpload(new Request(origin + "/api/files/mine/application-document", { method: "POST", body: pdf(), headers: { ...headers, origin, "x-file-name": "a.pdf", "x-upload-key": randomUUID() } }), at());
  assert.deepEqual([sent.status, (await sent.json()).error], [503, "closed"]);
  const send = (address, init) => realApplication(new Request(origin + address, { ...init, headers: { ...init.headers, host, origin, cookie: headers.cookie } }), { params: Promise.resolve({ application: application.id }) });
  const refused = await sendApplication(id("applicantDraft"), application.id, application.revision, send);
  assert.deepEqual([refused.ok, refused.code], [false, "uploads_closed"]);
});

test("a vendor uploads, deletes, sends, corrects and sends again", async () => {
  const me = "applicantDraft", account = id(me), send = browser(me), key = randomUUID();
  let { application } = await screen(me);
  const read = async () => { const answer = await readBox(account, application.id, send); assert.ok(answer.ok, JSON.stringify(answer)); return answer.value; };

  const [status, first] = await put(me, "رخصة تجارية.pdf", pdf("one"), key);
  assert.equal(status, 201);
  assert.equal((await put(me, "رخصة تجارية.pdf", pdf("one"), key))[1].result.id, first.result.id, "the same press never saves a second file");
  await put(me, "second.pdf", pdf("two"));
  const [, wrong] = await put(me, "program.pdf", Buffer.from("MZ not a pdf"));
  assert.equal(wrong.fields.file, "wrong_type");
  let box = await read();
  assert.deepEqual([box.open, box.kept.length, box.drafts.map(({ name }) => name).sort(), box.limits.maxBytes], [true, 0, ["second.pdf", "رخصة تجارية.pdf"], 32 * 1024 * 1024]);
  assert.deepEqual(await deleteDraft(account, box.drafts.find(({ name }) => name === "second.pdf"), send), { ok: true, value: null });

  // Nobody else reaches the file or the application.
  const stranger = browser("applicantMore");
  assert.equal((await stranger("/api/files/" + first.result.id, { method: "GET", headers: {} })).status, 404);
  assert.equal((await readBox(account, application.id, stranger)).code, "other_account");
  assert.equal((await saveDocuments(id("applicantMore"), application.id, application.revision, [], stranger)).code, "missing");
  const { application: theirs } = await screen("applicantMore");
  assert.equal((await saveDocuments(id("applicantMore"), theirs.id, theirs.revision, [first.result.id], stranger)).fields.documents, "invalid");

  assert.deepEqual((await sendApplication(account, application.id, application.revision, send)).fields, { documents: "required" });
  const saved = await saveDocuments(account, application.id, application.revision, [first.result.id], send);
  assert.ok(saved.ok, JSON.stringify(saved));
  assert.equal((await sendApplication(account, application.id, application.revision, send)).code, "stale");
  const sent = await sendApplication(account, application.id, saved.value.revision, send);
  assert.deepEqual([sent.ok, sent.value.status], [true, "submitted"]);
  assert.deepEqual(await screen(me), { kind: "sent" });

  // Staff ask for a correction. The sent file is still there and can be taken out.
  assert.ok((await decideApplication(added.staff, application.id, sent.value.revision, "ask", "أرسل نسخة أوضح")).ok);
  ({ application } = await screen(me));
  assert.equal(application.reason, "أرسل نسخة أوضح");
  box = await read();
  assert.deepEqual([box.kept.map(({ id }) => id), box.drafts], [[first.result.id], []]);
  const [, better] = await put(me, "better.pdf", pdf("three"));
  const changed = await saveDocuments(account, application.id, application.revision, [better.result.id], send);
  assert.ok(changed.ok);
  assert.deepEqual((await read()).kept.map(({ name }) => name), ["better.pdf"]);
  assert.equal((await sendApplication(account, application.id, changed.value.revision, send)).value.status, "submitted");
});

test("a file with a virus is refused and cannot be sent", async () => {
  const me = "applicantMore", account = id(me), send = browser(me), { application } = await screen(me);
  const [, bad] = await put(me, "bad.pdf", pdf(simulatedVirus));
  assert.ok(await uploads.scan() > 0);
  const box = await readBox(account, application.id, send);
  assert.equal(box.value.drafts[0].scan, "refused");
  assert.equal((await saveDocuments(account, application.id, application.revision, [bad.result.id], send)).ok, false);
});

test("after a refusal the new application has the same details and no documents, once", async () => {
  const me = "applicantRefused", account = id(me), old = await added.read(account);
  const answers = await Promise.all([startAgain(account, browser(me)), startAgain(account, browser(me))]);
  assert.ok(answers.every(({ ok }) => ok), JSON.stringify(answers));
  const mine = await added.read(account);
  assert.deepEqual(answers.map(({ value }) => value.id), [mine.id, mine.id]);
  assert.notEqual(mine.id, old.id);
  const { documents: _, ...details } = old.steps;
  assert.deepEqual([mine.status, mine.steps], ["draft", details]);
  assert.equal((await screen(me)).kind, "open");
  assert.equal((await made.as(null, "SELECT count(*)::int AS n FROM service_private.applications WHERE person=$1", [account]))[0].n, 2);
});

test("applying again changes nothing unless the last application was refused, and never half", async () => {
  const before = await added.read(id("applicantMore"));
  assert.deepEqual((await startAgain(id("applicantMore"), browser("applicantMore"))).value.id, before.id);
  assert.equal((await startAgain(id("shopper"), browser("shopper"))).value, null);

  // Another store took the link in the meantime: nothing is started.
  const mine = await added.read(id("applicantRefused")), person = added.reach(id("applicantRefused"));
  await made.as(null, "UPDATE service_private.applications SET status='refused', sent_at=now(), sent_steps=steps WHERE id=$1", [mine.id]);
  await made.as(null, "INSERT INTO souqak.stores VALUES ($1,true)", [mine.steps.store.link]);
  assert.deepEqual((await applyAgain(person)).errors, { link: "taken" });
  assert.equal((await added.read(id("applicantRefused"))).id, mine.id);
});
