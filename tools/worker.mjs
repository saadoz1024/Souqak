// The worker: one process beside the app for the work that no person waits for (lib/server/jobs.ts).
//
//   node tools/worker.mjs
//
// It takes the same settings as the app, and SOUQAK_WORKER_DATABASE_URL. What is not connected is left out.
// A half-filled block of settings or a wrong login ends it at the start with 1, and so does a database that is away. Several may run at once. After SIGTERM it starts
// nothing new and ends within 10 seconds: what it could not finish, the next worker does. When a job hangs it ends by
// itself with 1, so whoever runs it has to start it again (compose.yaml: restart: unless-stopped).
import { readIntegrations } from "../lib/server/integrations.ts";
import { runJobs, workerJobs } from "../lib/server/jobs.ts";
import { createOutbox, readSmsPerDay } from "../lib/server/outbox.ts";
import { lookUpPayments, sendRefunds } from "../lib/server/payments.ts";
import { paymentsDatabase, workerDatabase } from "../lib/server/worker-db.ts";

const stopping = new AbortController();
let started = false;
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => {
  stopping.abort();
  // Nothing is claimed yet, and a database that is silent would hold up the start for longer than 10 seconds.
  if (!started) process.exit();
});

try {
  const integrations = readIntegrations(process.env);
  const { jobs, off } = await workerJobs({
    integrations,
    worker: await workerDatabase(),
    payments: await paymentsDatabase(),
    smsPerDay: readSmsPerDay(process.env),
    createOutbox, lookUpPayments, sendRefunds,
  });
  console.log(`The worker runs: ${jobs.map(job => job.name).join(", ")}.${off.length ? ` Not connected: ${off.join(", ")}.` : ""}`);
  started = true;
  if (await runJobs(jobs, stopping.signal)) console.log("The worker has finished its work and ends.");
  // Nobody asked it to end: a job hangs.
  if (!stopping.signal.aborted) process.exitCode = 1;
} catch (error) {
  // These errors name a setting and never repeat its value.
  console.error("The worker did not start:", error.message);
  process.exitCode = 1;
}
// Not by itself: open connections, or work that hangs, would keep the process alive.
process.exit();
