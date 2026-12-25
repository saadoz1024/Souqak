import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { cleanName, inspect } from "../lib/server/file-content.ts";
import { fileServices, type FileServices } from "../lib/server/file-store.ts";
import { createFiles } from "../lib/server/files.ts";
import { readIntegrations } from "../lib/server/integrations.ts";
import type { Member, Person } from "../lib/server/request.ts";
import { createSimulatedFileStore } from "../lib/server/simulated-file-store.ts";
import * as mine from "../app/api/files/mine/[purpose]/[[...record]]/route.ts";
import * as ofStore from "../app/api/files/of/[store]/[purpose]/[[...record]]/route.ts";
import * as one from "../app/api/files/[id]/route.ts";
import { gif, jpeg, pdf, png } from "./file-samples.ts";

const origin = "http://127.0.0.1:3000";
const id = "f-11111111-1111-1111-1111-111111111111";
const click = "22222222-2222-2222-2222-222222222222";
const rule = {
  ownerKind: "store", mediaTypes: ["image/png"], maxBytes: 40 * 1024 * 1024, maxFiles: 8,
  readPermissions: ["vendor.catalog.read"], writePermissions: ["vendor.catalog.write"],
};

test("the content decides what a file is", () => {
  assert.deepEqual(inspect(png(600, 700)), { mediaType: "image/png", width: 600, height: 700 });
  assert.deepEqual(inspect(gif(3, 4)), { mediaType: "image/gif", width: 3, height: 4 });
  assert.deepEqual(inspect(jpeg(800, 600)), { mediaType: "image/jpeg", width: 800, height: 600 });
  assert.deepEqual(inspect(pdf()), { mediaType: "application/pdf" });
  // A phone stores an upright photo on its side, and adds a film after the end.
  for (const littleEndian of [true, false])
    assert.deepEqual(inspect(Buffer.concat([jpeg(800, 600, { turn: 6, littleEndian }), Buffer.from("film")])),
      { mediaType: "image/jpeg", width: 600, height: 800 });
  assert.deepEqual(inspect(jpeg(800, 600, { turn: 3 })), { mediaType: "image/jpeg", width: 800, height: 600 });

  for (const other of ["", "<html><script>alert(1)</script>", "MZ\x90\x00", "PK\x03\x04", "<svg xmlns=''/>", " %PDF-1.7 %%EOF"])
    assert.equal(inspect(Buffer.from(other, "latin1")), "wrong_type", other);
  assert.equal(inspect(Buffer.from("%PDF-1.7 cut off")), "broken");
  assert.equal(inspect(png(0, 700)), "broken");
  assert.equal(inspect(png(10_000, 5_001)), "too_many_pixels");
  // Every place where a picture can be cut off.
  for (const whole of [png(600, 700), jpeg(800, 600, { turn: 6 })])
    for (let length = 8; length < whole.length; length += 1)
      assert.equal(inspect(whole.subarray(0, length)), "broken", String(length));
});

test("a name is safe and ends the way its content does", () => {
  for (const [given, type, expected] of [
    ["كوب.PNG", "image/png", "كوب.PNG"],
    ["C:\\fakepath\\cup.jpeg", "image/jpeg", "cup.jpeg"],
    ["../../etc/passwd", "application/pdf", "passwd.pdf"],
    ["invoice\u202efdp.exe", "application/pdf", "invoicefdp.exe.pdf"],
    ["logo.ai", "application/pdf", "logo.ai"],
    ["line\r\nbreak.gif", "image/gif", "linebreak.gif"],
    [".pdf", "application/pdf", "file.pdf"],
    ["\u200f", "image/png", "file.png"],
    [`${"😀".repeat(300)}.png`, "image/png", `${"😀".repeat(200)}.png`],
  ] as const) assert.equal(cleanName(given, type), expected);
});

type Answers = Record<string, unknown>;
function files(answers: Answers, { permissions = ["vendor.catalog.read", "vendor.catalog.write"], signedIn = true,
  services = null }: { permissions?: string[]; signedIn?: boolean; services?: FileServices | null } = {}) {
  const calls: string[] = [];
  const query = async (sql: string) => {
    // The outer function names the call: file_limits(open_file(...)) is file_limits.
    const name = /souqak\.(\w+)\(/.exec(sql)![1]!;
    calls.push(name);
    if (answers[name] instanceof Error) throw answers[name];
    return { rows: [{ answer: answers[name] }], rowCount: 1 };
  };
  const person = { accountId: "user-a", query, transaction: async work => work(query) } as Person;
  const who = {
    person: async () => signedIn ? person : null,
    member: async (_: Headers, merchantId: string): Promise<Member | null> => signedIn ? { ...person, merchantId,
      memberships: merchantId === "shop-a" ? [{ userId: "user-a", merchantId, active: true, permissions }] : [] } : null,
    staff: async () => null,
    businesses: async () => null,
  };
  return { ...createFiles({ who, guest: query, origin } as Parameters<typeof createFiles>[0], services), calls };
}
function request(method: string, body?: BodyInit | null, extra: Record<string, string> = {}, search = "") {
  return new Request(`${origin}/api/files${search}`, { method, body,
    headers: { host: "127.0.0.1:3000", origin, ...extra }, ...(body && { duplex: "half" }) } as RequestInit);
}
const upload = (content: Uint8Array, extra: Record<string, string> = {}) => request("POST", content as BodyInit,
  { "content-length": String(content.length), "x-file-name": "cup.png", "x-upload-key": click, ...extra });
const json = (body: unknown) => request("PUT", JSON.stringify(body), { "content-type": "application/json" });
const said = async (response: Response) => [response.status, await response.json()];

test("without both blocks, storage and scanner, nobody can upload", async () => {
  assert.equal(fileServices(), null);
  const storage = { SOUQAK_S3_ENDPOINT: "https://s3.example", SOUQAK_S3_REGION: "auto", SOUQAK_S3_BUCKET: "files",
    SOUQAK_S3_KEY: "invented", SOUQAK_S3_SECRET: "invented" };
  const scanner = { SOUQAK_CLAMAV: "scanner:3310" };
  assert.equal(readIntegrations(storage).files, null);
  assert.equal(readIntegrations(scanner).files, null);
  assert.notEqual(readIntegrations({ ...storage, ...scanner }).files, null);
  // The routes ask fileServices(), which reads the settings of the process once.
  const shared = globalThis as typeof globalThis & { souqakIntegrations?: unknown };
  delete shared.souqakIntegrations;
  Object.assign(process.env, storage, scanner);
  try {
    assert.notEqual(fileServices(), null);
  } finally {
    for (const setting of Object.keys({ ...storage, ...scanner })) delete process.env[setting];
    delete shared.souqakIntegrations;
  }
  const closed = files({ file_limits: rule, read_files: { outcome: "ok", files: [], history: [] } });
  assert.deepEqual(await said(await closed.box(upload(png(600, 600)), "shop-a", "product-picture", "cup")),
    [503, { error: "closed" }]);
  assert.deepEqual(closed.calls, ["file_limits"], "nothing was started");
  const list = await closed.box(request("GET"), "shop-a", "product-picture", "cup");
  assert.equal(((await list.json()) as { result: { open: boolean } }).result.open, false);

  // Without a database every address is closed, whatever is asked.
  const context = { params: Promise.resolve({ store: "shop-a", purpose: "product-picture", id }) };
  for (const answer of [ofStore.POST(upload(png(1, 1)), context), mine.POST(upload(png(1, 1)), context),
    mine.GET(request("GET"), context), one.GET(request("GET"), context), one.DELETE(request("DELETE"), context)])
    assert.equal((await answer).status, 404);

  // The simulated ones never become part of the app.
  for (const folder of ["app", "components", "lib"]) {
    const entries = await readdir(new URL(`../${folder}/`, import.meta.url), { recursive: true, withFileTypes: true });
    await Promise.all(entries.filter(entry => /\.tsx?$/.test(entry.name)).map(async entry =>
      assert.doesNotMatch(await readFile(join(entry.parentPath, entry.name), "utf8"), /["'].*simulated-file-store/, entry.name)));
  }
});

test("the simulated storage works only in the system's temporary folder", async t => {
  const folder = await mkdtemp(join(tmpdir(), "souqak-files-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  for (const outside of [process.cwd(), tmpdir(), join(folder, "..", "..")])
    assert.throws(() => createSimulatedFileStore(outside), /only in the system's temporary folder/);
  const store = createSimulatedFileStore(folder);
  for (const key of ["../escape", "", "a/b"]) await assert.rejects(store.put(key, png(1, 1)), /Invalid content key/);
  await store.put(click, Buffer.from("whole"));
  const kept = (await store.get(click))!;
  assert.deepEqual([kept.bytes, await new Response(kept.stream).text()], [5, "whole"]);
  await store.delete(click);
  await store.delete(click);
  assert.equal(await store.get(click), null);
  assert.deepEqual(await readdir(folder), []);
});

// Remembers what it was asked, and keeps nothing.
function memory(fail = false) {
  const kept = new Map<string, Uint8Array>();
  const services: FileServices = {
    store: {
      put: async (key, content) => { if (fail) throw Error("disk full"); kept.set(key, content); },
      get: async key => kept.has(key) ? { bytes: kept.get(key)!.length, stream: new Blob([kept.get(key) as BlobPart]).stream() } : null,
      delete: async key => { kept.delete(key); },
    },
    scanner: { scan: async () => "clean" },
  };
  return { services, kept };
}
const accepts = { file_limits: rule, begin_upload: { outcome: "ok" }, next_file_cleaning: [] };

test("wrong uploads are refused before anything is stored", async () => {
  const { services, kept } = memory();
  const handle = files(accepts, { services });
  const send = (content: Uint8Array, extra?: Record<string, string>) =>
    handle.box(upload(content, extra), "shop-a", "product-picture", "cup").then(said);
  assert.deepEqual(await send(png(600, 600), { "x-upload-key": "", "x-file-name": "", "content-length": "" }),
    [400, { error: "invalid", fields: { key: "required", name: "required", file: "required" } }]);
  assert.deepEqual(await send(png(600, 600), { "x-upload-key": "1", "x-file-name": "%", "content-length": "99999999" }),
    [400, { error: "invalid", fields: { key: "invalid", name: "invalid", file: "too_large" } }]);
  assert.ok(!handle.calls.includes("begin_upload"));

  const page = Buffer.from("<html><script>alert(1)</script></html>");
  assert.deepEqual(await send(page), [400, { error: "invalid", fields: { file: "wrong_type" } }]);
  for (const length of [-1, 1])
    assert.deepEqual(await send(png(600, 600), { "content-length": String(png(600, 600).length + length) }),
      [400, { error: "invalid", fields: { file: "incomplete" } }]);
  assert.equal(handle.calls.filter(call => call === "file_cleaned").length, 3, "each key is forgotten");
  assert.equal(kept.size, 0);
});

test("a permission is checked before the database is asked for the work", async () => {
  const { services } = memory();
  const reader = files(accepts, { services, permissions: ["vendor.catalog.read"] });
  const wrongStore = files(accepts, { services });
  const signedOut = files(accepts, { services, signedIn: false });
  const place = ["product-picture", "cup"] as const;
  assert.deepEqual(await said(await reader.box(upload(png(600, 600)), "shop-a", ...place)), [403, { error: "denied" }]);
  assert.deepEqual(await said(await wrongStore.box(upload(png(600, 600)), "shop-b", ...place)), [403, { error: "denied" }]);
  assert.deepEqual(await said(await signedOut.box(upload(png(600, 600)), "shop-a", ...place)), [401, { error: "signed_out" }]);
  assert.deepEqual([...reader.calls, ...wrongStore.calls, ...signedOut.calls], ["file_limits", "file_limits"]);
  assert.equal((await reader.box(json({ files: [] }), "shop-a", ...place)).status, 403);
  assert.equal((await reader.file(json({ revision: "1", draft: id }), id)).status, 403);
  assert.equal((await reader.file(request("DELETE", null, {}, "?revision=1"), id)).status, 403);
  assert.ok(!reader.calls.some(call => ["arrange_files", "replace_file", "delete_file"].includes(call)));
  // A store's purpose has no place among a person's own files, and nobody learns that it exists.
  assert.equal((await wrongStore.box(request("GET"), null, ...place)).status, 404);
});

test("another site, a wrong method and wrong fields get a clear answer", async () => {
  const { box, file, calls } = files({ ...accepts, open_file: { outcome: "missing" } }, memory());
  const place = ["shop-a", "product-picture"] as const;
  for (const extra of [{ origin: "http://evil.invalid" }, { host: "evil.invalid" }] as Record<string, string>[])
    assert.equal((await box(upload(png(600, 600), extra), ...place, "cup")).status, 403);
  assert.equal((await box(json({ files: [] }), ...place, null)).status, 405, "drafts have no order");
  assert.equal((await box(request("GET"), "Shop A", "product-picture", "cup")).status, 404);
  assert.equal((await file(request("GET"), "../../secret")).status, 404);
  assert.deepEqual(await said(await box(request("GET", null, {}, "?as=Shop%20B"), ...place, "cup")),
    [400, { error: "invalid", fields: { as: "invalid" } }]);
  assert.deepEqual(calls, []);
  for (const wrong of [undefined, "x", [null], [{ id, revision: 1 }], [{ id: "cup", revision: "1" }],
    [{ id, revision: "1" }, { id, revision: "1" }]])
    assert.deepEqual(await said(await box(json({ files: wrong }), ...place, "cup")),
      [400, { error: "invalid", fields: { files: "invalid" } }]);
  assert.deepEqual(await said(await file(json({ revision: 1 }), id)),
    [400, { error: "invalid", fields: { revision: "invalid", draft: "required" } }]);
  assert.deepEqual(await said(await file(request("DELETE"), id)),
    [400, { error: "invalid", fields: { revision: "required" } }]);
});

test("no more is held in memory than allowed, and it is given back", async () => {
  const { services } = memory();
  const { box } = files({ ...accepts, finish_upload: { outcome: "too_many" } }, { services });
  const size = 33 * 1024 * 1024;
  let end!: () => void;
  // Announces a large file and sends nothing yet.
  const slow = new ReadableStream({ start: controller => { end = () => controller.close(); } });
  const send = (body: BodyInit) => box(request("POST", body, { "content-length": String(size), "x-file-name": "a", "x-upload-key": click }),
    "shop-a", "product-picture", "cup");
  const first = send(slow);
  await new Promise(resolve => setTimeout(resolve, 20));
  const second = await send(png(1, 1) as BodyInit);
  assert.equal(second.headers.get("retry-after"), "10");
  assert.deepEqual(await said(second), [503, { error: "busy" }]);
  end();
  assert.equal((await first).status, 400);
  assert.deepEqual(await said(await send(png(1, 1) as BodyInit)), [400, { error: "invalid", fields: { file: "incomplete" } }]);
});

test("a visitor who leaves in the middle leaves nothing behind", async () => {
  const { services, kept } = memory();
  const { box, calls } = files(accepts, { services });
  const leaving = new AbortController();
  const slow = new ReadableStream({ start: controller => controller.enqueue(png(600, 600)) });
  const sent = new Request(request("POST", slow, { "content-length": "9999", "x-file-name": "a", "x-upload-key": click }),
    { signal: leaving.signal });
  const answer = box(sent, "shop-a", "product-picture", "cup");
  setTimeout(() => leaving.abort(), 20);
  assert.equal((await answer).status, 400);
  assert.deepEqual([calls.at(-1), kept.size], ["file_cleaned", 0]);
});

test("a failure is not reported as saved, and a lost answer is not reported as failed", async () => {
  const place = ["shop-a", "product-picture", "cup"] as const;
  async function run(answers: Answers, storageFails = false) {
    const { services, kept } = memory(storageFails);
    const { box, calls } = files({ ...accepts, ...answers }, { services });
    const answer = await said(await box(upload(png(600, 600)), ...place));
    return { answer, kept: kept.size, forgotten: calls.includes("file_cleaned") };
  }
  const lost = Object.assign(Error("secret detail"), { code: "COMMIT_UNKNOWN" });
  assert.deepEqual(await run({ finish_upload: lost }),
    { answer: [503, { error: "unconfirmed" }], kept: 1, forgotten: false });
  assert.deepEqual(await run({ finish_upload: Error("secret table name") }),
    { answer: [503, { error: "unavailable" }], kept: 0, forgotten: true });
  assert.deepEqual(await run({ finish_upload: { outcome: "too_many" } }),
    { answer: [409, { error: "too_many" }], kept: 0, forgotten: true });
  // The storage may still take it after it said no, so its key stays noted for the cleaning.
  assert.deepEqual(await run({}, true), { answer: [503, { error: "unavailable" }], kept: 0, forgotten: false });
});

test("content with another length than at its upload is not handed out", async () => {
  const opened = { outcome: "ok", public: true, sha256: "invented", storageKey: click,
    file: { id, name: "a.png", mediaType: "image/png", bytes: 5, scan: "clean" } };
  for (const [content, expected] of [["whole", 200], ["<html>another page</html>", 503]] as const) {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({ pull(controller) { controller.enqueue(Buffer.from(content)); controller.close(); },
      cancel() { cancelled = true; } }, { highWaterMark: 0 });
    const services = { store: { get: async () => ({ bytes: content.length, stream }) } } as unknown as FileServices;
    const answer = await files({ open_file: opened }, { services }).file(request("GET"), id);
    assert.equal(answer.status, expected);
    assert.equal(cancelled, expected === 503, "the storage can stop sending");
    if (expected === 200) assert.equal(await answer.text(), content);
  }
});

test("who may not read learns nothing, and nobody gets content before its scan", async () => {
  const file = { id, name: "a.pdf", mediaType: "application/pdf", bytes: 5, scan: "waiting" };
  const waiting = { outcome: "waiting", public: false, file, store: "shop-a", permissions: ["business.document.read"] };
  const get = (answers: Answers, options = {}) => files(answers, options).file(request("GET", null, {}, "?as=shop-a"), id);
  assert.deepEqual(await said(await get({ open_file: waiting }, { permissions: ["business.document.read"] })),
    [409, { error: "waiting", file }]);
  assert.deepEqual(await said(await get({ open_file: waiting })), [404, { error: "missing" }], "the server's own check");
  assert.deepEqual(await said(await get({ open_file: { outcome: "missing" } })), [404, { error: "missing" }]);
  assert.equal((await get({ open_file: waiting }, { signedIn: false })).status, 401);
});
