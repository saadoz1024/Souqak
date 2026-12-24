// The worker: one process beside the app for the work that no person waits for (lib/server/jobs.ts).
//
//   node tools/worker.mjs
//
// It takes the same settings as the app, and SOUQAK_WORKER_DATABASE_URL. What is not connected is left out.
// A half-filled block of settings stops it at the start. Several may run at once. After SIGTERM it starts
// nothing new and ends within 10 seconds: what it could not finish, the next worker does.
import { readIntegrations } from "../lib/server/integrations.ts";
import { runJobs, workerJobs } from "../lib/server/jobs.ts";
import { createOutbox } from "../lib/server/outbox.ts";
import { lookUpPayments, sendRefunds } from "../lib/server/payments.ts";
import { paymentsDatabase, workerDatabase } from "../lib/server/worker-db.ts";

const stopping = new AbortController();
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => stopping.abort());

try {
  const integrations = readIntegrations(process.env);
  const { jobs, off } = workerJobs({
    integrations,
    worker: await workerDatabase(),
    payments: await paymentsDatabase(),
    createOutbox, lookUpPayments, sendRefunds,
  });
  console.log(`The worker runs: ${jobs.map(job => job.name).join(", ")}.${off.length ? ` Not connected: ${off.join(", ")}.` : ""}`);
  if (await runJobs(jobs, stopping.signal)) console.log("The worker has finished its work and ends.");
} catch (error) {
  // These errors name a setting and never repeat its value.
  console.error("The worker did not start:", error.message);
  process.exitCode = 1;
}
// Not by itself: open connections, or work that hangs, would keep the process alive.
process.exit();
