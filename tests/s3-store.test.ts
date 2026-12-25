import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { inspect } from "node:util";
import type { FileStore } from "../lib/server/file-store.ts";
import { within } from "../lib/server/integrations.ts";
import { createS3Store, signed } from "../lib/server/s3-store.ts";

const key = "11111111-2222-4333-8444-555555555555";
const login = { region: "invented-region", key: "INVENTEDKEY", secret: "invented/secret+1" };
const hash = (content: Uint8Array | string) => createHash("sha256").update(content).digest("hex");
const text = async (stream: ReadableStream<Uint8Array>) => new Response(stream).text();

type Handler = (request: IncomingMessage, response: ServerResponse, content: Buffer) => void;

/** An invented storage in this process. As with S3, its answers have an ETag. */
async function storage(t: TestContext, handler: Handler, limits = {}, path = "/storage/v1/s3") {
  const server = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    try {
      for await (const part of request) parts.push(part);
    } catch {
      return;
    }
    response.setHeader("ETag", '"invented"');
    handler(request, response, Buffer.concat(parts));
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`;
  return { endpoint, store: createS3Store({ endpoint, bucket: "files", ...login }, limits) };
}
const says = (response: ServerResponse, status: number, code: string) =>
  response.writeHead(status, { "Content-Type": "application/xml" }).end(`<?xml version="1.0"?><Error><Code>${code}</Code></Error>`);

/** The error has this message and tells neither address nor login. */
const quietly = (message: RegExp) => (error: Error) => {
  assert.match(error.message, message);
  assert.equal(error.name, "StorageError");
  assert.doesNotMatch(inspect(error), /127\.0\.0\.1|INVENTED|invented/);
  return true;
};

test("the signature is the one of Amazon's own examples", () => {
  const amazon = { region: "us-east-1", key: "AKIAIOSFODNN7EXAMPLE", secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" };
  const now = new Date("2013-05-24T00:00:00Z");
  const sign = (method: string, path: string, headers: Record<string, string>, content = "") =>
    signed(amazon, method, new URL("https://examplebucket.s3.amazonaws.com" + path), headers, Buffer.from(content), now).Authorization;
  assert.equal(sign("GET", "/test.txt", { range: "bytes=0-9" }),
    "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,"
    + "SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,"
    + "Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
  assert.match(sign("PUT", "/test%24file.text", { date: "Fri, 24 May 2013 00:00:00 GMT",
    "x-amz-storage-class": "REDUCED_REDUNDANCY" }, "Welcome to Amazon S3.")!,
  /Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd$/);
});

test("the path of the address is signed, and region and service are not guessed from its name", () => {
  // Made with another program: curl 8.23 --aws-sigv4 aws:amz:eu-central-1:s3, for the same address and time.
  const signer = { ...login, region: "eu-central-1" };
  for (const [address, signature] of [
    ["https://invented.storage.supabase.co/storage/v1/s3",
      "5aa352ae47b975d80a907ee4da59b5677c9f769ff20edcafc3f8309508b39515"],
    ["https://s3.us-west-2.amazonaws.com", "a7302a2e805d34339359b8f0d03d9ab38b1694fab0ab44e60c3430afe1d7720d"],
  ] as const) {
    const { Authorization } = signed(signer, "GET", new URL(`${address}/files/${key}`), {}, new Uint8Array(),
      new Date("2026-01-02T03:04:05Z"));
    assert.equal(Authorization, "AWS4-HMAC-SHA256 Credential=INVENTEDKEY/20260102/eu-central-1/s3/aws4_request,"
      + `SignedHeaders=host;x-amz-content-sha256;x-amz-date,Signature=${signature}`);
  }
});

test("content is saved, read and deleted under its key, and every request is signed", async t => {
  const kept = new Map<string, Buffer>();
  const { endpoint, store } = await storage(t, (request, response, content) => {
    const { method, url, headers } = request;
    // The server signs the same request itself, as a real one does.
    const time = headers["x-amz-date"] as string;
    const now = new Date(time.replace(/^(....)(..)(..)T(..)(..)(..)Z$/, "$1-$2-$3T$4:$5:$6Z"));
    assert.ok(Math.abs(Date.now() - Number(now)) < 60_000);
    const own = signed(login, method!, new URL(url!, endpoint),
      headers["content-type"] ? { "content-type": headers["content-type"] } : {}, content, now);
    assert.equal(headers.authorization, own.Authorization);
    assert.equal(headers["x-amz-content-sha256"], hash(content));
    assert.equal(headers["accept-encoding"], "identity");
    if (method === "PUT") {
      assert.equal(headers["content-length"], String(content.length), "in one piece, with its length");
      kept.set(url!, content);
      return response.end();
    }
    const found = kept.get(url!);
    // Content that is gone already: Google says 404, Amazon and Supabase say 204.
    if (method === "DELETE") return kept.delete(url!) ? response.writeHead(204).end() : says(response, 404, "NoSuchKey");
    return found ? response.writeHead(200, { "Content-Length": found.length }).end(found) : says(response, 404, "NoSuchKey");
  });

  assert.equal(await store.get(key), null);
  const content = Buffer.alloc(3_000_000, "سوقك");
  await store.put(key, content);
  assert.deepEqual([...kept.keys()], [`/storage/v1/s3/files/${key}`]);
  const found = await store.get(key);
  assert.equal(found!.bytes, content.length);
  assert.equal(hash(Buffer.from(await new Response(found!.stream).arrayBuffer())), hash(content));
  await store.delete(key);
  await store.delete(key);
  assert.equal(await store.get(key), null);
});

test("an address with or without a path or a slash at the end works", async t => {
  for (const [path, asked] of [["", "/files/"], ["/", "/files/"], ["/storage/v1/s3/", "/storage/v1/s3/files/"]] as const) {
    let url: string | undefined;
    const { store } = await storage(t, (request, response) => {
      url = request.url;
      response.writeHead(204).end();
    }, {}, path);
    await store.delete(key);
    assert.equal(url, asked + key);
  }
});

test("only content that is really missing counts as missing", async t => {
  for (const [status, code] of [[404, "NoSuchBucket"], [404, ""], [403, "SignatureDoesNotMatch"], [500, "InternalError"]] as const) {
    const { store } = await storage(t, (_, response) => says(response, status, code));
    const expected = quietly(new RegExp(`^The storage refused: ${status}${code && ` ${code}`}$`));
    await assert.rejects(store.get(key), expected);
    await assert.rejects(store.put(key, Buffer.from("a")), expected);
    await assert.rejects(store.delete(key), expected);
  }
});

test("a server that says yes to everything is no storage", async t => {
  for (const status of [200, 201, 202, 204]) {
    const { store } = await storage(t, (_, response) => {
      // The others are wrong with an ETag too.
      if (status === 200) response.removeHeader("ETag");
      response.writeHead(status).end(status === 204 ? undefined : "<html>invented</html>");
    });
    const expected = quietly(new RegExp(`^The storage does not answer like S3: ${status} NOT_S3$`));
    await assert.rejects(store.put(key, Buffer.from("a")), expected);
    await assert.rejects(store.get(key), expected);
    // S3 itself says 204 here.
    if (status !== 204) await assert.rejects(store.delete(key), expected);
  }
});

test("a storage that sends us elsewhere is refused by its number, and nobody follows", async t => {
  // Amazon does so when the region is wrong. Whoever follows gets an answer that looks right.
  const { store } = await storage(t, ({ url, method }, response) => {
    if (url === "/other") return response.writeHead(method === "DELETE" ? 204 : 200).end();
    response.setHeader("Location", "/other");
    says(response, 301, "PermanentRedirect");
  });
  const expected = quietly(/^The storage refused: 301 PermanentRedirect$/);
  await assert.rejects(store.get(key), expected);
  await assert.rejects(store.put(key, Buffer.from("a")), expected);
  await assert.rejects(store.delete(key), expected);
});

test("after a put that failed the content can still be there, whole", async t => {
  let kept: Buffer | undefined;
  const { store } = await storage(t, ({ method }, response, content) => {
    if (method !== "PUT") return response.writeHead(200, { "Content-Length": kept!.length }).end(kept);
    kept = content;
    response.destroy();
  });
  await assert.rejects(store.put(key, Buffer.from("whole")), quietly(/^The storage did not answer: /));
  assert.equal(await text((await store.get(key))!.stream), "whole");
});

test("a storage that is silent or gone is an error, soon", async t => {
  const { store: silent } = await storage(t, () => {}, { callMs: 100 });
  // Port 9 of this computer: nobody listens there.
  const gone = createS3Store({ endpoint: "http://127.0.0.1:9", bucket: "files", ...login });
  for (const store of [silent, gone]) {
    await assert.rejects(store.get(key), quietly(/^The storage did not answer: /));
    await assert.rejects(store.put(key, Buffer.from("a")), quietly(/^The storage did not answer: /));
    await assert.rejects(store.delete(key), quietly(/^The storage did not answer: /));
  }
});

test("content that breaks off or stops coming never looks whole", async t => {
  const start = (response: ServerResponse) => response.writeHead(200, { "Content-Length": 10 }).write("half");
  const { store: broken } = await storage(t, (_, response) => {
    start(response);
    setTimeout(() => response.destroy(), 20);
  });
  const { store: stuck } = await storage(t, (_, response) => { start(response); }, { silenceMs: 100 });
  for (const store of [broken, stuck])
    await assert.rejects(text((await store.get(key))!.stream), quietly(/^The storage did not answer: /));
  const { store: noLength } = await storage(t, (_, response) => { response.write("a"); response.end("b"); });
  await assert.rejects(noLength.get(key), quietly(/^The storage gave no length: NO_LENGTH$/));
});

test("a storage that only drips is cut off, although it is never silent", async t => {
  const { store } = await storage(t, (_, response) => {
    response.writeHead(200, { "Content-Length": 100 });
    let left = 100;
    const drip = setInterval(() => {
      left -= 1;
      response.write("a");
      if (!left) response.end();
    }, 20);
    response.on("close", () => clearInterval(drip));
  }, { callMs: 500 });
  await assert.rejects(async () => text((await store.get(key))!.stream),
    quietly(/^The storage did not answer: TimeoutError$/));
});

test("a slow reader is not cut off, and one who leaves ends the request", async t => {
  const { store } = await storage(t, (_, response) => {
    response.writeHead(200, { "Content-Length": 8 }).write("half");
    setTimeout(() => response.end("half"), 20);
  }, { callMs: 1_000, silenceMs: 1_000 });
  const slow = (await store.get(key))!.stream.getReader();
  await slow.read();
  // Longer than all the time that the storage has.
  await new Promise(resolve => setTimeout(resolve, 1_200));
  assert.equal(Buffer.from((await slow.read()).value!).toString(), "half");
  assert.equal((await slow.read()).done, true);

  let left: Promise<unknown> | undefined;
  const { store: open } = await storage(t, (_, response) => {
    left = once(response, "close");
    response.writeHead(200, { "Content-Length": 8 }).write("half");
  });
  await (await open.get(key))!.stream.cancel();
  await left;
});

test("one who leaves a download that broke off hears nothing of it", async t => {
  const { store } = await storage(t, (_, response) => {
    response.writeHead(200, { "Content-Length": 10 }).write("half");
    setTimeout(() => response.destroy(), 20);
  });
  const { stream } = (await store.get(key))!;
  await new Promise(resolve => setTimeout(resolve, 200));
  await stream.cancel();
});

/** A fetch that has lost its signal, with an answer that never ends. `left`: whether somebody ended it. */
function deaf(t: TestContext, status = 200) {
  const answer = { left: false };
  const body = new ReadableStream({ cancel() { answer.left = true; } });
  t.mock.method(globalThis, "fetch", async () =>
    new Response(body, { status, headers: { ETag: '"invented"', "Content-Length": "10" } }));
  const store = createS3Store({ endpoint: "https://s3.example", bucket: "files", ...login }, { callMs: 100, silenceMs: 100 });
  return { answer, store };
}

for (const [name, status, call] of [
  ["a put", 200, store => store.put(key, Buffer.from("a"))],
  ["a delete", 200, store => store.delete(key)],
  ["a refused get", 403, store => store.get(key)],
  ["the content of a get", 200, async store => text((await store.get(key))!.stream)],
] as [string, number, (store: FileStore) => Promise<unknown>][]) {
  test(`${name} ends in time, also when fetch has lost its signal`, async t => {
    const { answer, store } = deaf(t, status);
    await assert.rejects(within(2_000, () => call(store)), quietly(/^The storage did not answer: TimeoutError$/));
    if (name === "the content of a get") assert.equal(answer.left, true, "the connection is not left open");
  });
}

test("one who leaves ends the request, also when fetch has lost its signal", async t => {
  const { answer, store } = deaf(t);
  await (await store.get(key))!.stream.cancel();
  assert.equal(answer.left, true);
});

test("a key that is not ours never reaches the storage", async t => {
  const { store } = await storage(t, () => assert.fail("asked"));
  for (const wrong of ["", "../other", key + "/a", key.toUpperCase().replace("1", "A")]) {
    await assert.rejects(async () => store.get(wrong), /Invalid content key/);
    await assert.rejects(async () => store.put(wrong, Buffer.from("a")), /Invalid content key/);
    await assert.rejects(async () => store.delete(wrong), /Invalid content key/);
  }
});

test("a wrong setting is named at the start and not repeated", () => {
  const right = { endpoint: "https://storage.googleapis.com", bucket: "files", ...login };
  createS3Store(right);
  for (const near of ["storage", "localhost", "127.0.0.1", "[::1]"])
    createS3Store({ ...right, endpoint: `http://${near}:7070` });
  for (const [setting, change] of [
    ["ENDPOINT", { endpoint: "invented" }], ["ENDPOINT", { endpoint: "http://invented.example" }],
    ["ENDPOINT", { endpoint: "http://127.invented.example" }], ["ENDPOINT", { endpoint: "http://[2001:db8::1]:7070" }],
    ["ENDPOINT", { endpoint: "https://invented:invented@s3.example" }], ["ENDPOINT", { endpoint: "https://s3.example/?invented" }],
    ["REGION", { region: "invented/1" }], ["BUCKET", { bucket: "../invented" }], ["BUCKET", { bucket: "invented/1" }],
    ["KEY", { key: "invented\n" }], ["SECRET", { secret: "invented " }],
  ] as const) assert.throws(() => createS3Store({ ...right, ...change }), (error: Error & { code: string }) => {
    assert.equal(error.code, "SOUQAK_S3_" + setting);
    assert.doesNotMatch(inspect(error), /invented/);
    return true;
  });
});
