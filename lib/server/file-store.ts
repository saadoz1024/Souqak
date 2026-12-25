// Where the content of files is kept, and who looks for viruses in it. Server only.
//
// Neither is chosen yet, so fileServices() is null and nobody can upload. That is code on purpose:
// no setting may switch on a storage or a scanner that Souqak's owner has not approved.
// simulated-file-store.ts has the invented ones for tests. Nothing in the app may import it.
import type { Query } from "./db.ts";

/**
 * One key is one content, which never changes. Each call gives up by itself within a minute. For the stream of
 * get() only the time counts that the storage takes, not the time of a slow reader.
 */
export type FileStore = Readonly<{
  /**
   * Whole or not at all. After a failure get() may still find the content, whole, when only the answer was lost:
   * whoever calls must delete() the key later.
   */
  put(key: string, content: Uint8Array): Promise<void>;
  /** Null when there is no such content. */
  get(key: string): Promise<{ bytes: number; stream: ReadableStream<Uint8Array> } | null>;
  /** Succeeds too when the content is gone already. */
  delete(key: string): Promise<void>;
}>;

export type VirusScanner = Readonly<{
  scan(content: ReadableStream<Uint8Array>): Promise<"clean" | "refused">;
}>;

export type FileServices = Readonly<{ store: FileStore; scanner: VirusScanner }>;

/** Null until both are chosen: a file that nobody scans could never be opened. */
export function fileServices(): FileServices | null {
  return null;
}

/**
 * Scans what waits and saves the results. Returns how many files got one. `query` belongs to the
 * scanner's own login (sq_scanner in the migration), never to a person's request. A file whose scan
 * fails keeps waiting, and the database offers it again after 10 minutes.
 */
export async function scanWaitingFiles(query: Query, { store, scanner }: FileServices): Promise<number> {
  const { rows } = await query("SELECT souqak.next_file_scans(10) AS keys");
  let results = 0;
  for (const key of rows[0]!.keys as string[]) {
    try {
      const content = await store.get(key);
      // Replaced or deleted since the list was made.
      if (!content) continue;
      await query("SELECT souqak.set_scan_result($1,$2)", [key, await scanner.scan(content.stream)]);
      results += 1;
    } catch (error) {
      console.error("A file could not be scanned:", (error as Error | undefined)?.name);
    }
  }
  return results;
}
