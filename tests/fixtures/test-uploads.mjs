// Uploads for local checks: the real handlers of the app with the SIMULATED storage and virus scanner.
// The app itself has neither (lib/server/file-store.ts), and nothing in it imports this. A check puts
// `answer` in front of the app: it takes the requests about files and the sending of an application.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applications, sendApplication } from "../../lib/server/applications.ts";
import { scanWaitingFiles } from "../../lib/server/file-store.ts";
import { createFiles } from "../../lib/server/files.ts";
import { app } from "../../lib/server/request.ts";
import { WrongAccount } from "../../lib/server/route.ts";
import { serve } from "../../lib/server/service.ts";
import { createSimulatedFileStore, createSimulatedVirusScanner } from "../../lib/server/simulated-file-store.ts";

/** The built app has its own copy of WrongAccount, and the handlers here only know theirs. */
const ownErrors = who => new Proxy(who, { get: (from, name) => typeof from[name] !== "function" ? from[name] : async (...given) => {
  try { return await from[name](...given); } catch (error) { throw typeof error?.unnamed === "boolean" ? new WrongAccount(error.unnamed) : error; }
} });

/** `as` comes from openTestPeople, whose app has to be open already. */
export async function openTestUploads({ as }) {
  const folder = await mkdtemp(join(tmpdir(), "souqak-uploads-"));
  const services = { store: createSimulatedFileStore(folder), scanner: createSimulatedVirusScanner() };
  return {
    seedContent: (key, content) => services.store.put(key, content),
    /** The answer to a request, or null when it is not about files. */
    async answer(request) {
      const open = await app(), running = { ...open, who: ownErrors(open.who) }, path = new URL(request.url).pathname.split("/").slice(1).map(decodeURIComponent);
      if (path[0] !== "api") return null;
      if (path[1] === "files" && path[2] === "mine") return createFiles(running, services).box(request, null, path[3], path[4] ?? null);
      if (path[1] === "files" && path[2] === "of" && (path.length === 5 || path.length === 6))
        return createFiles(running, services).box(request, path[3], path[4], path[5] ?? null);
      if (path[1] === "files" && path.length === 3) return createFiles(running, services).file(request, path[2]);
      if (path[1] === "applications" && path.length === 3 && path[2] !== "again" && request.method === "POST") {
        const input = await request.clone().json().catch(() => null);
        // Only the answer to a missing document depends on whether uploads are open.
        return input?.action === "send" ? serve(running, request, found => found.who.person(request.headers),
          { POST: { takes: ["action", "revision"], run: (person, { revision }) => sendApplication(person, path[2], revision, true) } })
          : applications(running, request, path[2]);
      }
      return null;
    },
    /** The scanner works when a check asks for it. Answers how many files got a result. */
    scan: () => scanWaitingFiles(async (sql, values) => ({ rows: await as(null, sql, values), rowCount: null }), services),
    close: () => rm(folder, { recursive: true, force: true }),
  };
}
