// SIMULATED storage and virus scanner, for tests only. Nothing in the app may import this file.
import { realpathSync } from "node:fs";
import { open, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { Readable } from "node:stream";
import type { FileStore, VirusScanner } from "./file-store.ts";

const contentKey = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Keeps content in a folder that the test made inside the system's temporary folder, and removes. */
export function createSimulatedFileStore(folder: string): FileStore {
  // Real paths, so that a link cannot lead out of the temporary folder.
  const real = realpathSync(folder);
  const inside = relative(realpathSync(tmpdir()), real);
  if (!inside || inside.startsWith("..") || isAbsolute(inside)) {
    throw Error("The simulated storage works only in the system's temporary folder");
  }
  function place(key: string) {
    if (!contentKey.test(key)) throw Error("Invalid content key");
    return join(real, key);
  }

  return Object.freeze({
    async put(key: string, content: Uint8Array) {
      const path = place(key);
      const part = `${path}.part`;
      const file = await open(part, "wx");
      try {
        try {
          await file.writeFile(content);
          await file.sync();
        } finally {
          await file.close();
        }
        // Only whole content ever has the name that get() looks for.
        await rename(part, path);
      } catch (error) {
        await rm(part, { force: true });
        throw error;
      }
    },
    async get(key: string) {
      const file = await open(place(key), "r").catch(error => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (!file) return null;
      const { size } = await file.stat();
      return { bytes: size, stream: Readable.toWeb(file.createReadStream()) as ReadableStream<Uint8Array> };
    },
    async delete(key: string) {
      const path = place(key);
      await Promise.all([rm(path, { force: true }), rm(`${path}.part`, { force: true })]);
    },
  });
}

/** Invented words. A real test virus would alarm the computer's own protection. */
export const simulatedVirus = "SOUQAK-SIMULATED-VIRUS";

/** Finds no real virus. It refuses content that holds the invented words above. */
export function createSimulatedVirusScanner(): VirusScanner {
  return Object.freeze({
    async scan(content: ReadableStream<Uint8Array>) {
      const chunks: Uint8Array[] = [];
      for await (const chunk of content) chunks.push(chunk);
      return Buffer.concat(chunks).includes(simulatedVirus) ? "refused" : "clean";
    },
  });
}
