// Cleanup for tests that start a browser or a server: every step has a limit, runs even when an earlier one
// failed, and a step that fails or does not end fails the test.
import { execFile } from "node:child_process";
import { once } from "node:events";
import { connect } from "node:net";
import { promisify } from "node:util";

export async function within(name, work, ms = 5000) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${name} did not end in ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([work(), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Steps are [name, work, limit in ms]. Call it last: afterwards nothing may keep the process alive. */
export async function cleanUp(steps) {
  const errors = [];
  for (const [name, work, ms] of steps) {
    const start = Date.now();
    try {
      await within(name, work, ms);
      console.log(`Cleanup: ${name}, ${Date.now() - start} ms`);
    } catch (error) {
      errors.push(error);
      console.error(`Cleanup FAILED: ${name}: ${error.message}`);
    }
  }
  // Only fires when something is still open. Then it is a failure, never a quiet exit.
  setTimeout(() => {
    console.error("Still open after cleanup:", process.getActiveResourcesInfo().join(", "));
    process.exit(1);
  }, 5000).unref();
  if (errors.length) throw new AggregateError(errors, errors.map(({ message }) => message).join("; "));
}

/** Ends a child and everything it started. Outside Windows the child has to be started with `detached`. */
export async function endTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  if (process.platform === "win32")
    await promisify(execFile)("taskkill", ["/pid", String(child.pid), "/T", "/F"], { timeout: 4000, windowsHide: true });
  else process.kill(-child.pid, "SIGKILL");
  await exited;
}

export async function assertNoListener(port) {
  const socket = connect(port, "127.0.0.1");
  try {
    await once(socket, "connect");
  } catch (error) {
    if (error.code === "ECONNREFUSED") return;
    throw error;
  } finally {
    socket.destroy();
  }
  throw new Error(`Port ${port} still answers`);
}
