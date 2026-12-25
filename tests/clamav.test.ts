import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { test, type TestContext } from "node:test";
import { createClamav } from "../lib/server/clamav.ts";

const stream = (...parts: string[]) => new ReadableStream<Uint8Array>({
  start(controller) {
    for (const part of parts) controller.enqueue(Buffer.from(part));
    controller.close();
  },
});
const named = (name: string, message: RegExp) => (error: Error) => {
  assert.equal(error.name, name);
  assert.match(error.message, message);
  return true;
};

async function listen(t: TestContext, handler: (socket: Socket) => void) {
  const sockets = new Set<Socket>();
  const server = createServer(socket => {
    sockets.add(socket.on("error", () => {}));
    handler(socket);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { for (const socket of sockets) socket.destroy(); server.close(); });
  return `127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** An invented clamd: reads INSTREAM as ClamAV describes it, then gives the answer for the content. */
const clamd = (t: TestContext, answer: (content: Buffer, socket: Socket) => string | null) => listen(t, socket => {
  let got = Buffer.alloc(0);
  socket.on("data", part => {
    got = Buffer.concat([got, part]);
    const command = "zINSTREAM\0";
    if (got.length < command.length) return;
    assert.equal(got.toString("latin1", 0, command.length), command);
    const parts: Buffer[] = [];
    for (let at = command.length; at + 4 <= got.length;) {
      const length = got.readUInt32BE(at);
      if (!length) {
        const text = answer(Buffer.concat(parts), socket);
        if (text !== null) socket.end(text);
        return;
      }
      parts.push(got.subarray(at + 4, at + 4 + length));
      at += 4 + length;
    }
  });
});

test("a clean file is clean, and the scanner got all of it", async t => {
  let got = "";
  const address = await clamd(t, content => { got = content.toString(); return "stream: OK\0"; });
  // The empty part in the middle must not end the stream.
  assert.equal(await createClamav({ address }).scan(stream("one", "", "two")), "clean");
  assert.equal(got, "onetwo");
  const large = "x".repeat(1_000_000);
  assert.equal(await createClamav({ address }).scan(stream(large, large, large)), "clean");
  assert.equal(got.length, 3_000_000);
});

test("a file with a virus is refused, also when the answer comes in pieces", async t => {
  const address = await clamd(t, (_, socket) => {
    socket.write("stream: Invented.Test");
    setTimeout(() => socket.end("-1 FOUND\0"), 20);
    return null;
  });
  assert.equal(await createClamav({ address }).scan(stream("a")), "refused");
});

test("any other answer is neither clean nor refused", async t => {
  for (const answer of ["INSTREAM size limit exceeded. ERROR\0", "stream: OK and more\0", "UNKNOWN COMMAND\0", "\0"]) {
    const address = await clamd(t, () => answer);
    await assert.rejects(createClamav({ address }).scan(stream("a")), named("ScannerFailed",
      answer.includes("limit") ? /StreamMaxLength/ : /could not scan/));
  }
  // Broken off before the end of the answer.
  const address = await clamd(t, () => "stream: OK");
  await assert.rejects(createClamav({ address }).scan(stream("a")), named("ScannerUnreachable", /closed/));
});

test("an answer before the whole file was sent never makes it clean", async t => {
  const address = await listen(t, socket => { socket.write("stream: OK\0"); });
  let cancelled = false;
  const endless = new ReadableStream<Uint8Array>({
    async pull(controller) {
      await new Promise(resolve => setTimeout(resolve, 5));
      controller.enqueue(Buffer.from("a"));
    },
    cancel() { cancelled = true; },
  });
  await assert.rejects(createClamav({ address }).scan(endless), named("ScannerFailed", /could not scan/));
  assert.ok(cancelled, "the storage can stop sending");
});

test("a scanner that is gone or silent is unreachable, soon", async t => {
  // Port 9 of this computer: nobody listens there.
  await assert.rejects(createClamav({ address: "127.0.0.1:9" }).scan(stream("a")), named("ScannerUnreachable", /ECONNREFUSED/));
  const silent = await listen(t, socket => { socket.resume(); });
  await assert.rejects(createClamav({ address: silent }, { scanMs: 100 }).scan(stream("a")),
    named("ScannerUnreachable", /too slow/));
  // It takes nothing either, so the sending itself is stuck.
  const stuck = await listen(t, socket => { socket.pause(); });
  await assert.rejects(createClamav({ address: stuck }, { scanMs: 300 }).scan(stream(..."abcdefgh".split("")
    .map(letter => letter.repeat(4_000_000)))), named("ScannerUnreachable", /too slow/));
});

test("content that breaks off is never called clean", async t => {
  const address = await clamd(t, () => assert.fail("the end was sent"));
  const broken = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(Buffer.from("half")); },
    pull(controller) { controller.error(new Error("The storage broke off")); },
  });
  await assert.rejects(createClamav({ address }).scan(broken), /The storage broke off/);
});

test("a wrong setting is named at the start and not repeated", () => {
  createClamav({ address: "scanner:3310" });
  createClamav({ address: "[::1]:3310" });
  for (const address of ["invented", "invented:", "invented:0", "invented:70000", "tcp://invented:3310", "invented 1:3310"])
    assert.throws(() => createClamav({ address }), (error: Error & { code: string }) =>
      error.code === "SOUQAK_CLAMAV" && !/invented/.test(error.message));
});
