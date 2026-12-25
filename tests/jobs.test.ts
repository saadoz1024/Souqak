// The worker's loop and its list of work, with stand-ins for the database, the storage and the companies.
// The claims of the real database are in worker-claims.mjs, and the process itself is in worker.test.mjs.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { setImmediate as turn, setTimeout as pause } from "node:timers/promises";
import { format } from "node:util";
import type { Query, Result } from "../lib/server/db.ts";
import type { FileStore } from "../lib/server/file-store.ts";
import type { Mail, Payment, Sms } from "../lib/server/integrations.ts";
import {
  cleanFiles, expireOrders, runJobs, scanFiles, sendMessages, usual, workerJobs, type Job, type Limits, type Parts,
} from "../lib/server/jobs.ts";
import { createS3Store } from "../lib/server/s3-store.ts";

const fast: Limits = { graceMs: 40, roundMs: 60_000, longestPauseMs: 4, shortPauseMs: 0 };
const never = new AbortController().signal;
const limit = { timeout: 10_000 };

/** Everything the worker writes, as it would stand in the log. */
function listen(t: TestContext) {
  const lines: string[] = [];
  for (const level of ["log", "warn", "error"] as const)
    t.mock.method(console, level, (...words: unknown[]) => { lines.push(format(...words)); });
  return lines;
}

/** The stop signal. A test that fails still ends its workers, else the process would never end. */
function stopper(t: TestContext) {
  const stop = new AbortController();
  t.after(() => stop.abort());
  return stop;
}

/** The limit of a round here, a number that no pause has. */
const roundMs = 299_999;

/** The pauses the loop asks for. None of them takes any time. */
function skipPauses(t: TestContext) {
  const pauses: number[] = [];
  const real = setTimeout;
  t.mock.method(globalThis, "setTimeout", ((end: () => void, ms: number) => {
    if (ms === roundMs) return real(end, ms);
    pauses.push(ms);
    return real(end, 0);
  }) as typeof setTimeout);
  return pauses;
}

/** Hands out each key once, as the database does. Every statement takes a moment, so two workers mix. */
function database(count: number) {
  const names = Array.from({ length: count }, (_, index) => `key-${index}`);
  const toScan = [...names], toClean = [...names];
  const scanned: string[] = [], cleaned: string[] = [];
  const query: Query = async (sql, values = []) => {
    const row = (() => {
      if (sql.includes("next_file_scans")) return { keys: toScan.splice(0, values[0] as number) };
      if (sql.includes("next_file_cleaning")) return { keys: toClean.splice(0, values[0] as number) };
      if (sql.includes("set_scan_result")) scanned.push(`${values[0]} ${values[1]}`);
      else if (sql.includes("file_cleaned")) cleaned.push(...values[0] as string[]);
      else throw new Error(sql);
      return {};
    })();
    await turn();
    return { rows: [row], rowCount: 1 } satisfies Result;
  };
  return { names, toScan, scanned, cleaned, query };
}

/** The content of a key is the key itself. What is in `stuck` cannot be deleted. */
function storage(stuck: string[] = []) {
  const read: string[] = [], deleted: string[] = [];
  const store: FileStore = {
    put: async () => {},
    get: async key => {
      read.push(key);
      return { bytes: key.length, stream: new Blob([key]).stream() };
    },
    delete: async key => {
      await turn();
      if (stuck.includes(key)) throw new Error(`No answer about ${key}`);
      deleted.push(key);
    },
  };
  return { store, read, deleted };
}

test("two workers and one hundred jobs: each is done once", limit, async t => {
  const { names, scanned, cleaned, query } = database(100);
  const { store, read, deleted } = storage();
  const stop = stopper(t);
  const busy = new Set<string>();
  const worker = (name: string) => {
    const scanner = { scan: async (content: ReadableStream<Uint8Array>) => {
      busy.add(name);
      await new Response(content).text();
      return "clean" as const;
    } };
    const check: Job = { name: "check", pauseMs: 1, work: async () => {
      if (scanned.length >= 100 && cleaned.length >= 100) stop.abort();
      return 0;
    } };
    return runJobs([scanFiles(query, { store, scanner }), cleanFiles(query, store), check], stop.signal, fast);
  };
  assert.deepEqual(await Promise.all([worker("one"), worker("two")]), [true, true]);
  const sorted = [...names].sort();
  assert.deepEqual(scanned.sort(), sorted.map(name => `${name} clean`));
  for (const list of [read, deleted, cleaned]) assert.deepEqual(list.sort(), sorted);
  assert.deepEqual([...busy].sort(), ["one", "two"]);
});

test("a job that fails or hangs does not stop the others", limit, async t => {
  const lines = listen(t);
  const stop = stopper(t);
  let failed = 0, worked = 0;
  const jobs: Job[] = [
    { name: "fail", pauseMs: 1, work: async () => { failed += 1; throw new Error(); } },
    // Not even a job that fails before it gives a promise.
    { name: "fail at once", pauseMs: 1, work: () => { throw new Error(); } },
    { name: "hang", pauseMs: 1, work: () => new Promise(() => {}) },
    { name: "work", pauseMs: 1, work: async () => {
      worked += 1;
      if (worked >= 20 && failed >= 3) stop.abort();
      return 0;
    } },
  ];
  // The one that hangs is cut off after the grace time, and named.
  assert.equal(await runJobs(jobs, stop.signal, fast), false);
  assert.equal(lines.at(-1), "The worker stopped in the middle of: hang");
  assert.ok(lines.includes("The worker could not fail: Error"));
  assert.ok(lines.includes("The worker could not fail at once: Error"));
});

test("a round that never ends is named at its limit, and the worker ends by itself", limit, async t => {
  const lines = listen(t);
  let worked = 0;
  const work: Job = { name: "work", pauseMs: 1, work: async () => { worked += 1; return 0; } };
  const hang: Job = { name: "hang", pauseMs: 1, work: () => new Promise(() => {}) };
  // Nobody asks it to stop.
  assert.equal(await runJobs([hang, work], stopper(t).signal, { ...fast, roundMs: 100 }), false);
  assert.ok(worked > 1);
  const line = "The worker could not hang: no end after 0.1 seconds. It ends, to start again.";
  assert.deepEqual(lines.splice(0), [line, "The worker stopped in the middle of: hang"]);
  // One that ends after all, in the grace time, is no reason to say that all is well.
  const slow: Job = { name: "hang", pauseMs: 1, work: async () => { await pause(200); return 0; } };
  assert.equal(await runJobs([slow, work], stopper(t).signal, { ...fast, roundMs: 100, graceMs: 5_000 }), false);
  assert.deepEqual(lines, [line]);
});

test("after failures the pause doubles up to a limit, and a success ends that", limit, async t => {
  listen(t);
  const pauses = skipPauses(t);
  const stop = stopper(t);
  const rounds = [0, ...Array<null>(8).fill(null), 0, null, 3, null, 0];
  const work = async () => {
    const round = rounds.shift();
    if (round === null) throw new Error();
    if (!rounds.length) stop.abort();
    return round!;
  };
  assert.equal(await runJobs([{ name: "try", pauseMs: 3_000, work }], stop.signal, { ...usual, roundMs }), true);
  assert.deepEqual(pauses, [
    3_000, 6_000, 12_000, 24_000, 48_000, 96_000, 192_000, 300_000, 300_000, 3_000,
    6_000, usual.shortPauseMs, 6_000, usual.graceMs,
  ]);
});

test("after the stop nothing new starts, and what runs may end", limit, async t => {
  const lines = listen(t);
  const stop = stopper(t);
  const seen: string[] = [];
  const work = async () => {
    seen.push("start");
    if (seen.length === 5) stop.abort();
    await pause(5);
    seen.push("end");
    return 1;
  };
  assert.equal(await runJobs([{ name: "work", pauseMs: 0, work }], stop.signal, { ...fast, graceMs: 5_000 }), true);
  await pause(20);
  assert.deepEqual(seen, ["start", "end", "start", "end", "start", "end"]);
  // Asked to stop before it began.
  assert.equal(await runJobs([{ name: "work", pauseMs: 0, work }], stop.signal, fast), true);
  assert.equal(seen.length, 6);
  // A long pause does not hold up the end.
  const idle = stopper(t);
  const ended = runJobs([{ name: "idle", pauseMs: 60_000, work: async () => 0 }], idle.signal, fast);
  await pause(5);
  idle.abort();
  assert.equal(await ended, true);
  assert.deepEqual(lines, []);
});

test("the log names the work and a code, never what an error says", limit, async t => {
  const lines = listen(t);
  const secret = "postgresql://worker:hunter2@db.example/souqak";
  const errors: [unknown, string][] = [
    [new Error(secret), "Error"],
    [Object.assign(new Error(secret), { code: "57P01", detail: secret }), "Error 57P01"],
    [new TypeError(secret, { cause: Object.assign(new Error(secret), { code: "ECONNREFUSED" }) }), "TypeError ECONNREFUSED"],
    [Object.assign(new Error(secret), { code: 401 }), "Error 401"],
    [new TypeError(secret, { cause: Object.assign(new Error(secret), { code: 503 }) }), "TypeError 503"],
    // The number of these, 23, says nothing.
    [new DOMException(secret, "TimeoutError"), "TimeoutError"],
    [new TypeError(secret, { cause: new DOMException(secret, "TimeoutError") }), "TypeError TimeoutError"],
    [Object.assign(new Error(secret, { cause: new DOMException(secret, "TimeoutError") }), { code: 401 }), "Error 401"],
    [secret, "no code"], [null, "no code"], [undefined, "no code"],
  ];
  const expected = errors.map(([, code]) => `The worker could not look: ${code}`);
  const stop = stopper(t);
  await runJobs([{ name: "look", pauseMs: 0, work: async () => {
    const [error] = errors.shift()!;
    if (!errors.length) stop.abort();
    throw error;
  } }], stop.signal, fast);
  assert.deepEqual(lines, expected);
});

test("a worker claims only the file it scans, so after a stop the next worker has the others at once", limit, async t => {
  const { toScan, scanned, query } = database(10);
  const { store, read } = storage();
  const stop = stopper(t);
  const scanner = { scan: async () => {
    if (read.length === 3) stop.abort();
    return "refused" as const;
  } };
  assert.equal(await runJobs([scanFiles(query, { store, scanner })], stop.signal, fast), true);
  assert.deepEqual(read, ["key-0", "key-1", "key-2"]);
  assert.deepEqual(scanned, ["key-0 refused", "key-1 refused", "key-2 refused"]);
  assert.equal(toScan.length, 7);
});

test("when more files come than were asked for, each is scanned", limit, async () => {
  const { toScan, scanned, query } = database(5);
  const { store } = storage();
  const generous: Query = async (sql, values) => query(sql, sql.includes("next_file_scans") ? [5] : values);
  assert.equal(await scanFiles(generous, { store, scanner: { scan: async () => "clean" } }).work(never), 5);
  assert.deepEqual(scanned, ["key-0 clean", "key-1 clean", "key-2 clean", "key-3 clean", "key-4 clean"]);
  assert.equal(toScan.length, 0);
});

test("while the storage or the scanner is away, each try puts off one file, not all that wait", limit, async t => {
  const lines = listen(t);
  const pauses = skipPauses(t);
  const stop = stopper(t);
  const { scanned, query } = database(100);
  const { store } = storage();
  // As s3-store.ts and clamav.ts make them.
  const failure = (name: string, more = {}) => Object.assign(new Error("secret.example"), { name, ...more });
  let tries = 0;
  const job = scanFiles(query, {
    store: { ...store, get: async key => {
      tries += 1;
      if (tries <= 2) throw failure("StorageError", { code: "ECONNREFUSED" });
      return store.get(key);
    } },
    scanner: { scan: async () => {
      if (tries <= 5) throw failure("ScannerUnreachable");
      if (tries === 100) stop.abort();
      return "clean";
    } },
  });
  // The grace time is a real one: the last result is still being saved when the stop comes.
  assert.equal(await runJobs([job], stop.signal, { ...usual, roundMs, graceMs: roundMs }), true);
  assert.deepEqual(pauses.slice(0, 6), [6_000, 12_000, 24_000, 48_000, 96_000, usual.shortPauseMs]);
  // Five tries, five files. The other 95 follow as soon as both are back.
  assert.equal(scanned.length, 95);
  assert.equal(scanned[0], "key-5 clean");
  // The name says which of the two failed.
  assert.deepEqual(lines, [...Array(2).fill("StorageError ECONNREFUSED"), ...Array(3).fill("ScannerUnreachable")]
    .map(name => `The worker could not scan files: ${name}`));
});

test("the log says what is wrong with a storage, and nothing of what is in a file", limit, async t => {
  const lines = listen(t);
  const answers: ((response: ServerResponse) => void)[] = [
    // In two parts, so it goes out without a length.
    response => { response.setHeader("ETag", '"invented"').write("private "); response.end("content"); },
    // Without an ETag, as from a server that is no S3. Its answer looks like an error, but may be a file.
    response => { response.end("<Code>private</Code>"); },
  ];
  const server = createServer((_, response) => answers.shift()!(response)).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const store = createS3Store({ endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    region: "invented-region", bucket: "files", key: "INVENTEDKEY", secret: "invented-secret" });
  const stop = stopper(t);
  const query: Query = async () => {
    if (answers.length === 1) stop.abort();
    return { rows: [{ keys: [randomUUID()] }], rowCount: 1 };
  };
  const job = { ...scanFiles(query, { store, scanner: { scan: async () => "clean" } }), pauseMs: 0 };
  assert.equal(await runJobs([job], stop.signal, { ...fast, graceMs: 5_000 }), true);
  assert.deepEqual(lines, ["StorageError NO_LENGTH", "StorageError 200 NOT_S3"]
    .map(reason => `The worker could not scan files: ${reason}`));
});

test("a file that was replaced or deleted since the claim is passed by", limit, async () => {
  const { scanned, query } = database(3);
  const { store } = storage();
  const { work } = scanFiles(query, {
    store: { ...store, get: async key => key === "key-1" ? null : store.get(key) },
    scanner: { scan: async () => "clean" },
  });
  // More than 0 each time, so the next file comes at once and not after a pause.
  assert.deepEqual([await work(never), await work(never), await work(never), await work(never)], [1, 1, 1, 0]);
  assert.deepEqual(scanned, ["key-0 clean", "key-2 clean"]);
});

test("content that the storage did not delete stays noted", limit, async t => {
  const lines = listen(t);
  const { cleaned, query } = database(12);
  const { store } = storage(["key-1", "key-10", "key-11"]);
  const job = cleanFiles(query, store);
  assert.equal(await job.work(never), 9);
  assert.equal(cleaned.length, 9);
  assert.ok(!cleaned.includes("key-1"));
  // Nothing was deleted, so nothing is confirmed.
  assert.equal(await job.work(never), 0);
  assert.equal(cleaned.length, 9);
  assert.equal(await job.work(never), 0);
  assert.deepEqual(lines, ["The storage did not delete: 1", "The storage did not delete: 2"]);
});

test("a round counts what it finished, so that more work comes at once", limit, async () => {
  const orders = expireOrders(async () => ({ rows: [{ expired: 50 }], rowCount: 1 }));
  assert.equal(await orders.work(never), 50);
  const round = (sent: number, later: number, failed: number) =>
    sendMessages({ sendDue: async () => ({ sent, later, failed }) }).work(never);
  assert.equal(await round(0, 0, 0), 0);
  assert.equal(await round(2, 3, 1), 3);
  assert.equal(await round(0, 0, 2), 2);
  // Nobody takes messages now: a failure, so that the pause grows.
  await assert.rejects(round(0, 3, 0), { code: "NOT_TAKEN" });
  await assert.rejects(round(0, 3, 1), { code: "NOT_TAKEN" });
});

test("the worker does what is connected, says what is not, and needs its logins", limit, async () => {
  const asked: unknown[][] = [];
  const login = (name: string, allowed = true) => ({ query: async (sql: string) => {
    if (!allowed) throw new Error("secret.example");
    asked.push([name, sql]);
    return { rows: [{ expired: 0 }], rowCount: 1 } satisfies Result;
  } });
  const worker = login("worker"), payments = login("payments");
  const files = { store: storage().store, scanner: { scan: async () => "clean" as const } };
  const mail = {} as Mail, sms = {} as Sms, payment = {} as Payment;
  const parts: Parts = {
    integrations: { files, mail, sms, payment }, worker, payments, smsPerDay: 7,
    createOutbox: ({ query, ...companies }) => {
      asked.push(["outbox", query === worker.query, companies]);
      return { sendDue: async ({ most, signal }) => {
        asked.push(["send", most, signal]);
        return { sent: 4, later: 0, failed: 0 };
      } };
    },
    lookUpPayments: async (...given) => { asked.push(["look", ...given]); return { done: 1, unclear: 0 }; },
    // One that failed does not hold up the next one either.
    sendRefunds: async (...given) => { asked.push(["refund", ...given]); return { done: 0, unclear: 1 }; },
  };
  const all = await workerJobs(parts);
  assert.deepEqual(all.off, []);
  assert.deepEqual(all.jobs.map(job => job.name),
    ["expire unpaid orders", "scan files", "clean files", "send messages", "look up payments", "send refunds"]);
  const run = (name: string) => all.jobs.find(job => job.name === name)!.work(never);
  assert.deepEqual([await run("send messages"), await run("look up payments"), await run("send refunds")], [4, 1, 1]);
  // Only the payments login speaks about money, and about one payment at a time: a stop keeps no other one back.
  assert.deepEqual(asked, [["worker", "SELECT 1"], ["payments", "SELECT 1"], ["outbox", true, { mail, sms, smsPerDay: 7 }], ["send", 5, never],
    ["look", payment, payments, 1], ["refund", payment, payments, 1]]);

  const none = { files: null, mail: null, sms: null, payment: null };
  const names = async (integrations: Parts["integrations"]) => {
    const { jobs, off } = await workerJobs({ ...parts, payments: null, integrations });
    return [jobs.map(job => job.name), off];
  };
  assert.deepEqual(await names(none), [["expire unpaid orders"], ["files", "mail", "SMS", "payments"]]);
  assert.deepEqual(await names({ ...none, sms }), [["expire unpaid orders", "send messages"], ["files", "mail", "payments"]]);
  await assert.rejects(workerJobs({ ...parts, worker: null }), { code: "SOUQAK_WORKER_DATABASE_URL" });
  await assert.rejects(workerJobs({ ...parts, payments: null }), { code: "SOUQAK_PAYMENTS_DATABASE_URL" });
  // One that is set but wrong, such as the app's. Only the setting is named.
  const wrong = login("wrong", false);
  await assert.rejects(workerJobs({ ...parts, worker: wrong }),
    { code: "SOUQAK_WORKER_DATABASE_URL", message: "SOUQAK_WORKER_DATABASE_URL does not open the database as sq_worker" });
  await assert.rejects(workerJobs({ ...parts, payments: wrong }),
    { code: "SOUQAK_PAYMENTS_DATABASE_URL", message: "SOUQAK_PAYMENTS_DATABASE_URL does not open the database as sq_payments" });
});
