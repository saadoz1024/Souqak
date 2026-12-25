// The work that no person waits for: tools/worker.mjs runs it. Server only.
//
// Two workers at once do no harm. Not this file but the database hands out the work: every call that asks for
// it takes the rows for this worker ("skip locked") and puts off their next turn in the same statement. What a
// worker leaves unfinished, because it stopped or something failed, is handed out again after that time. Only a
// message is not, because it may have arrived (outbox.ts). So the work here has to be safe to do again, and a
// worker takes no more than it works on right now: a stop then holds up nothing that nobody has begun.
import type { Query } from "./db.ts";
import type { FileServices, FileStore } from "./file-store.ts";
import { wrongSetting, type Integrations, type Mail, type Payment, type Sms } from "./integrations.ts";

export type Job = Readonly<{
  name: string;
  /** How long to wait when there was nothing to do. */
  pauseMs: number;
  /** One round. Returns how much it did: after 0 comes the pause. Starts nothing new after `signal`. */
  work(signal: AbortSignal): Promise<number>;
}>;

// ---------------------------------------------------------------- The loop

export type Limits = Readonly<{
  /** After the stop, for what is running. Then the process ends anyway. */
  graceMs: number;
  /** For one round. Every honest one is shorter, so after this the job hangs, and the worker ends by itself. */
  roundMs: number;
  /** After many failures in a row. */
  longestPauseMs: number;
  /** After a round that did something: there may be more. */
  shortPauseMs: number;
}>;
const second = 1_000;
// Cloud Run kills the process 10 seconds after it asked it to stop, and so does our compose.yaml.
export const usual: Limits = { graceMs: 8_000, roundMs: 300_000, longestPauseMs: 300_000, shortPauseMs: 100 };

// Never the text of an error: it can quote an address, a key or what a person typed. The name says who failed, such
// as StorageError, and the code says why, a word or a number. Only the number of a DOMException, such as 23 for a time
// limit, says nothing. A cause without a code says its name, such as TimeoutError.
const why = (error: unknown) => {
  const { name, cause } = (error ?? {}) as { name?: unknown; cause?: unknown };
  const says = (word: unknown) => typeof word === "string" || typeof word === "number";
  const codes = [error, cause].map(one => one instanceof DOMException ? null : (one as { code?: unknown } | null)?.code);
  const code = [...codes, (cause as { name?: unknown } | null | undefined)?.name].find(says);
  return [name, code].filter(says).join(" ") || "no code";
};

/** Ends early, and without an error, when `signal` says so. */
const wait = (ms: number, signal: AbortSignal) => new Promise<void>(resolve => {
  if (signal.aborted) return resolve();
  const end = () => {
    clearTimeout(timer);
    signal.removeEventListener("abort", end);
    resolve();
  };
  const timer = setTimeout(end, ms);
  signal.addEventListener("abort", end);
});

async function repeat(job: Job, signal: AbortSignal, { roundMs, longestPauseMs, shortPauseMs }: Limits,
  hangs: () => void): Promise<void> {
  let failures = 0;
  let late: ReturnType<typeof setTimeout> | undefined;
  // After the stop the grace time is the limit.
  signal.addEventListener("abort", () => clearTimeout(late), { once: true });
  while (!signal.aborted) {
    let pauseMs = job.pauseMs;
    late = setTimeout(() => {
      console.error(`The worker could not ${job.name}: no end after ${roundMs / second} seconds. It ends, to start again.`);
      hangs();
    }, roundMs);
    try {
      if (await job.work(signal) > 0) pauseMs = shortPauseMs;
      failures = 0;
    } catch (error) {
      failures += 1;
      pauseMs = Math.max(pauseMs, Math.min(pauseMs * 2 ** failures, longestPauseMs));
      console.error(`The worker could not ${job.name}:`, why(error));
    } finally {
      clearTimeout(late);
    }
    await wait(pauseMs, signal);
  }
}

/**
 * Runs every job in a loop of its own, so that one that fails never stops the others. Ends after `signal`: true
 * when all work was finished, false when some was still running after the grace time. Ends by itself, with false,
 * when a job hangs: only a new process is sure to help, and the others finish first what they are doing.
 */
export async function runJobs(jobs: readonly Job[], signal: AbortSignal, limits: Limits = usual): Promise<boolean> {
  const running = new Set(jobs.map(job => job.name));
  const hung = new AbortController();
  const stop = AbortSignal.any([signal, hung.signal]);
  const all = Promise.all(jobs.map(async job => {
    await repeat(job, stop, limits, () => hung.abort());
    running.delete(job.name);
  }));
  const ended = new AbortController();
  const tooLate = (async () => {
    await new Promise<void>(resolve => {
      if (stop.aborted) resolve();
      else stop.addEventListener("abort", () => resolve(), { once: true });
    });
    await wait(limits.graceMs, ended.signal);
  })();
  await Promise.race([all, tooLate]);
  ended.abort();
  if (running.size) console.warn("The worker stopped in the middle of:", [...running].join(", "));
  return running.size === 0 && !hung.signal.aborted;
}

// ---------------------------------------------------------------- The work

const batch = 10;

/**
 * Looks for viruses in what was uploaded. Until then nobody can open it, so somebody may be waiting. That is why
 * it claims one file at a time: the others would wait 10 minutes after a stop. A failure ends the round, so that
 * the pause grows: while the scanner or the storage is away, each try puts off one file and not all that wait.
 */
export function scanFiles(query: Query, { store, scanner }: FileServices): Job {
  return { name: "scan files", pauseMs: 3 * second, work: async () => {
    const { rows } = await query("SELECT souqak.next_file_scans($1) AS keys", [1]);
    const keys = rows[0]!.keys as string[];
    // Every one that came: what is claimed and left out waits 10 minutes.
    for (const key of keys) {
      const content = await store.get(key);
      // Nothing is there when it was replaced or deleted since.
      if (content) await query("SELECT souqak.set_scan_result($1,$2)", [key, await scanner.scan(content.stream)]);
    }
    return keys.length;
  } };
}

/** Deletes content that belongs to no file any more. An upload does the same (files.ts), but not every day has one. */
export function cleanFiles(query: Query, store: FileStore): Job {
  return { name: "clean files", pauseMs: 60 * second, work: async () => {
    const { rows } = await query("SELECT souqak.next_file_cleaning($1) AS keys", [batch]);
    const keys = rows[0]!.keys as string[];
    if (!keys.length) return 0;
    const deleted = await Promise.allSettled(keys.map(async key => store.delete(key)));
    const gone = keys.filter((_, index) => deleted[index]!.status === "fulfilled");
    // What the storage did not delete stays noted, and comes back in 10 minutes.
    if (gone.length < keys.length) console.error("The storage did not delete:", keys.length - gone.length);
    if (gone.length) await query("SELECT souqak.file_cleaned(key) FROM unnest($1::uuid[]) AS key", [gone]);
    return gone.length;
  } };
}

/** Gives back what unpaid orders hold. The checkout does it too, but only when somebody buys. */
export function expireOrders(query: Query): Job {
  return { name: "expire unpaid orders", pauseMs: 30 * second, work: async () => {
    const { rows } = await query("SELECT souqak.expire_unpaid_orders($1) AS expired", [50]);
    return Number(rows[0]!.expired);
  } };
}

/** One statement in its own transaction, as in worker-db.ts. */
type Connection = Readonly<{ query: Query }>;
/** createOutbox of outbox.ts. */
type Outbox = Readonly<{
  sendDue(options: Readonly<{ most: number; signal: AbortSignal }>): Promise<Readonly<{ sent: number; later: number; failed: number }>>;
}>;

/** Sends the messages that are due. */
export function sendMessages(outbox: Outbox): Job {
  return { name: "send messages", pauseMs: 5 * second, work: async signal => {
    // One mail may take 45 seconds (mail.ts), and a round with many slow ones must not look like one that hangs.
    const { sent, later, failed } = await outbox.sendDue({ most: 5, signal });
    // Nothing got through: the company is away. A longer pause, so that not every message uses up its tries.
    if (later && !sent) throw Object.assign(new Error("No message was taken"), { code: "NOT_TAKEN" });
    return sent + failed;
  } };
}

/** lookUpPayments and sendRefunds of payments.ts. What stayed unclear comes back by itself, after a longer pause. */
type PaymentWork = (payment: Payment, database: Connection, batch: number) =>
  Promise<Readonly<{ done: number; unclear: number }>>;

export type Parts = Readonly<{
  integrations: Pick<Integrations, "files" | "mail" | "sms" | "payment">;
  /** The logins of sq_worker and sq_payments. Null when their setting is missing. */
  worker: Connection | null;
  payments: Connection | null;
  /** readSmsPerDay of outbox.ts. Without a number the database lets no SMS out. */
  smsPerDay: number;
  createOutbox(parts: Readonly<{ query: Query; mail: Mail | null; sms: Sms | null; smsPerDay: number }>): Outbox;
  lookUpPayments: PaymentWork;
  sendRefunds: PaymentWork;
}>;

/** One question. Without it a wrong login, such as the app's, would show only as a failure of every job. */
async function tryLogin(setting: string, role: string, { query }: Connection): Promise<void> {
  // When there was no connection, worker-db.ts has written the code. What the error says is not repeated.
  await query("SELECT 1").catch(() => { throw wrongSetting(setting, `does not open the database as ${role}`); });
}

/** What there is to do with what is connected, and what is off. Rejects when a login is missing or wrong. */
export async function workerJobs(parts: Parts): Promise<{ jobs: Job[]; off: string[] }> {
  const { integrations: { files, mail, sms, payment }, worker, payments, smsPerDay } = parts;
  if (!worker) throw wrongSetting("SOUQAK_WORKER_DATABASE_URL", "is missing");
  if (payment && !payments) throw wrongSetting("SOUQAK_PAYMENTS_DATABASE_URL", "is missing, but SOUQAK_PAYMENT is set");
  await tryLogin("SOUQAK_WORKER_DATABASE_URL", "sq_worker", worker);
  if (payment && payments) await tryLogin("SOUQAK_PAYMENTS_DATABASE_URL", "sq_payments", payments);
  const { query } = worker;
  const jobs = [expireOrders(query)];
  const off: string[] = [];

  if (files) jobs.push(scanFiles(query, files), cleanFiles(query, files.store));
  else off.push("files");
  if (mail || sms) jobs.push(sendMessages(parts.createOutbox({ query, mail, sms, smsPerDay })));
  if (!mail) off.push("mail");
  if (!sms) off.push("SMS");
  if (payment && payments) {
    const paying = (name: string, work: PaymentWork): Job => ({ name, pauseMs: 60 * second, work: async () => {
      const { done, unclear } = await work(payment, payments, 1);
      return done + unclear;
    } });
    jobs.push(paying("look up payments", parts.lookUpPayments), paying("send refunds", parts.sendRefunds));
  } else off.push("payments");
  return { jobs, off };
}
