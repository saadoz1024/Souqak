// tools/worker.mjs as a real process: how it starts, what it says and how it ends. The database, the payment
// company and the sender of messages are stand-ins. The work itself is in jobs.test.ts.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { constants, setPriority } from "node:os";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const worker = fileURLToPath(new URL("../tools/worker.mjs", import.meta.url));

// This test measures time, and its workers get the priority of this process. When the tests run below normal priority
// on a busy computer, even an empty process that only waits 8 seconds is gone after 13 to 26. Only on Windows may a
// process without special rights raise itself again.
if (process.platform === "win32") setPriority(constants.priority.PRIORITY_NORMAL);

const standIns = {
  "worker-db.ts": `
    const login = setting => process.env[setting] ? { async query(sql) {
      if (process.env[setting] === "wrong") throw Error("Database login is not allowed");
      // As a login that is let in while the database behind it says nothing. worker-db.ts gives up after 20 seconds.
      if (process.env[setting] === "asleep") {
        console.log("LOGIN");
        await new Promise(resolve => setTimeout(resolve, 20_000));
      }
      if (sql === "SELECT 1") return { rows: [{}], rowCount: 1 };
      console.log("ASKED", sql);
      // As a connection that is open and says nothing.
      if (process.env[setting] === "silent") await new Promise(resolve => setTimeout(resolve, 60_000));
      return { rows: [{ expired: 0 }], rowCount: 1 };
    } } : null;
    export const workerDatabase = async () => login("SOUQAK_WORKER_DATABASE_URL");
    export const paymentsDatabase = async () => login("SOUQAK_PAYMENTS_DATABASE_URL");`,
  "payments.ts": "export const lookUpPayments = async () => ({ done: 0, unclear: 0 }), sendRefunds = lookUpPayments;",
  "outbox.ts": "export const readSmsPerDay = () => 10, createOutbox = () => ({ sendDue: async () => ({ sent: 0, later: 0, failed: 0 }) });",
};
// Runs before the worker. It answers the worker's own imports, not those of other files. Windows cannot send
// SIGTERM to another process, so there a message stands for it.
const before = `
  import { registerHooks } from "node:module";
  const standIns = ${JSON.stringify(standIns)};
  registerHooks({ resolve(name, context, next) {
    const source = context.parentURL?.endsWith("/tools/worker.mjs") && standIns[name.split("/").at(-1)];
    return source ? { url: "data:text/javascript," + encodeURIComponent(source), shortCircuit: true } : next(name, context);
  } });
  // The 5 minutes for one round, without the wait.
  const real = setTimeout;
  if (process.env.HURRY) globalThis.setTimeout = (end, ms, ...more) => real(end, ms === 300_000 ? 300 : ms, ...more);
  if (process.platform === "win32") process.on("message", () => process.emit("SIGTERM"));`;

const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("SOUQAK_")));

/**
 * Starts the worker with only these settings. Once it has written `mark`, `seconds` begin, and it is asked to stop,
 * except when `stop` is false.
 */
async function run(t, settings, mark, stop = true) {
  const child = spawn(process.execPath, ["--import", "data:text/javascript," + encodeURIComponent(before), worker],
    { env: { ...clean, ...settings }, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  t.after(() => child.kill());
  let out = "", errors = "", began;
  child.stdout.setEncoding("utf8").on("data", text => {
    out += text;
    if (began || !mark || !out.includes(mark)) return;
    began = performance.now();
    if (!stop) return;
    if (process.platform === "win32") child.send("stop");
    else child.kill("SIGTERM");
  });
  child.stderr.setEncoding("utf8").on("data", text => { errors += text; });
  const [code, signal] = await once(child, "close");
  return { code, signal, out, errors, seconds: (performance.now() - began) / 1_000 };
}

test("the worker process", { concurrency: true, timeout: 30_000 }, async t => {
  await Promise.all([
    t.test("runs until it is asked to stop, and then ends by itself", async t => {
      const { code, signal, out, errors } = await run(t, { SOUQAK_WORKER_DATABASE_URL: "set" }, "ASKED");
      assert.deepEqual({ code, signal, errors }, { code: 0, signal: null, errors: "" });
      assert.deepEqual(out.split("\n"), [
        "The worker runs: expire unpaid orders. Not connected: files, mail, SMS, payments.",
        "ASKED SELECT souqak.expire_unpaid_orders($1) AS expired",
        "The worker has finished its work and ends.",
        "",
      ]);
    }),
    t.test("asked to stop in the middle of work that hangs, it still ends by itself before Cloud Run kills it", async t => {
      const { code, signal, out, errors, seconds } = await run(t, { SOUQAK_WORKER_DATABASE_URL: "silent" }, "ASKED");
      assert.deepEqual({ code, signal, errors },
        { code: 0, signal: null, errors: "The worker stopped in the middle of: expire unpaid orders\n" });
      assert.doesNotMatch(out, /finished/);
      assert.ok(seconds < 10, `It took ${seconds.toFixed(1)} seconds, and Cloud Run waits 10`);
    }),
    t.test("asked to stop before the database has let it in, it ends at once", async t => {
      const { code, signal, out, errors, seconds } = await run(t, { SOUQAK_WORKER_DATABASE_URL: "asleep" }, "LOGIN");
      assert.ok(seconds < 10, `It took ${seconds.toFixed(1)} seconds, and Cloud Run waits 10`);
      assert.deepEqual({ code, signal, out, errors }, { code: 0, signal: null, out: "LOGIN\n", errors: "" });
    }),
    t.test("ends by itself when a job hangs, with a code that starts it again", async t => {
      const { code, signal, out, errors, seconds } =
        await run(t, { SOUQAK_WORKER_DATABASE_URL: "silent", HURRY: "yes" }, "ASKED", false);
      assert.deepEqual({ code, signal, errors }, { code: 1, signal: null,
        errors: "The worker could not expire unpaid orders: no end after 300 seconds. It ends, to start again.\n"
          + "The worker stopped in the middle of: expire unpaid orders\n" });
      assert.doesNotMatch(out, /finished/);
      assert.ok(seconds < 10, `It took ${seconds.toFixed(1)} seconds: 0.3 for the round, and 8 for the other jobs`);
    }),
    t.test("does not start with a half-filled block, and never repeats a value", async t => {
      const { code, out, errors } = await run(t, { SOUQAK_WORKER_DATABASE_URL: "set", SOUQAK_S3_KEY: "hidden" });
      assert.equal(code, 1);
      assert.equal(out, "");
      assert.match(errors, /^The worker did not start: SOUQAK_S3_ENDPOINT is missing\. .*\n$/);
      assert.doesNotMatch(errors, /hidden/);
    }),
    t.test("does not start with a wrong login, and names the setting", async t => {
      const { code, out, errors } = await run(t, { SOUQAK_WORKER_DATABASE_URL: "wrong" });
      assert.deepEqual({ code, out, errors }, { code: 1, out: "",
        errors: "The worker did not start: SOUQAK_WORKER_DATABASE_URL does not open the database as sq_worker\n" });
    }),
    t.test("does not start without its own login", async t => {
      const { code, out, errors } = await run(t, { SOUQAK_DATABASE_URL: "hidden" });
      assert.deepEqual({ code, out, errors },
        { code: 1, out: "", errors: "The worker did not start: SOUQAK_WORKER_DATABASE_URL is missing\n" });
    }),
  ]);
});
