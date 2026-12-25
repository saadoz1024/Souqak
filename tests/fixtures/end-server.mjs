// How a test ends a PostgreSQL that it has started itself and whose data it throws away. A server that is started again on
// the same data needs a clean stop instead: pg_ctl -m fast.
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

/** Ends the server, in whatever state it is, and waits until it is gone. Give `pgCtl`, the path of pg_ctl, only when the
 * server has answered: pg_ctl looks for the PID file, and only then the server is sure to have one. */
export async function endServer(server, data, pgCtl) {
  if (!server?.pid || server.exitCode !== null || server.signalCode !== null) return;
  const exited = once(server, "exit");
  try {
    // Immediate: writing the data to a busy disk first can take longer than the time limit.
    if (pgCtl) execFileSync(pgCtl, ["-D", data, "-m", "immediate", "-w", "stop"], { timeout: 30_000 });
  } finally {
    // Whatever went wrong: a server that is left running keeps this process alive for ever. SIGQUIT comes first, because
    // a server that is killed leaves its shared memory behind (macOS, Linux). It gives its own processes 5 s to end.
    // Not on Windows: it has no shared memory to leave behind, and Node can answer with a file of the server's whole memory.
    server.kill(process.platform === "win32" ? "SIGKILL" : "SIGQUIT");
    await Promise.race([exited, delay(10_000, null, { ref: false })]);
    server.kill("SIGKILL");
    await exited;
  }
}
