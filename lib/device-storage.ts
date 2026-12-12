import { restore } from "./basket.ts";
import type { Product } from "./catalog.ts";
import {
  clearPending,
  reconcile,
  retire,
  stageEdit,
  type Edit,
} from "./device-journal.ts";
export const key = "souqak.demo.v1";
export async function withDeviceLock<T>(
  work: (ticket?: string) => Promise<T>,
  edit?: Edit,
): Promise<T> {
  const ticket = edit && stageEdit(edit);
  try {
    return await (navigator.locks
      ? navigator.locks.request(key, () => work(ticket))
      : work(ticket));
  } catch (error) {
    if (ticket) retire([ticket]);
    throw error;
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(key, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("guest");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Device storage blocked"));
  });
}

// Unlike separate localStorage calls in different renderers, one IndexedDB
// read/write transaction observes every previous committed increment.
export async function accessDevice(
  products: Product[],
  change?: "clear" | ((raw: string | null) => string | null),
  tickets: string[] = [],
): Promise<string | null> {
  const legacy = localStorage.getItem(key);
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction("guest", "readwrite");
      const store = transaction.objectStore("guest");
      const read = store.get(key);
      let result: string | null = null;
      let invalidLegacy = false;
      read.onsuccess = () => {
        try {
          let previous: string | null = read.result ?? null;
          if (
            (read.result === null || read.result === undefined) &&
            legacy !== null
          ) {
            try {
              const imported = restore(legacy, products);
              // A previous version could store null even on a failed import.
              // Never reimport valid legacy data over a committed clear.
              if (read.result === undefined)
                previous = JSON.stringify(imported);
            } catch {
              invalidLegacy = true;
            }
          }
          // Even an empty device needs a distinct revision so stale tabs
          // cannot mistake a clear for an unchanged, initially empty basket.
          result =
            change === "clear"
              ? JSON.stringify({
                  items: {},
                  saved: [],
                  revision: crypto.randomUUID(),
                })
              : reconcile(previous, products, tickets, change);
          // A malformed import must remain a failed read until a real edit
          // or clear commits. Never turn it into a successful empty read.
          if (
            result !== previous ||
            (read.result === undefined && previous !== null)
          ) {
            store.put(result, key);
            if (change === "clear") {
              localStorage.removeItem(key);
              clearPending();
            }
          }
        } catch {
          transaction.abort();
        }
      };
      transaction.oncomplete = () => {
        retire(tickets);
        if (invalidLegacy && result === null)
          reject(new Error("Unreadable previous basket"));
        else resolve(result);
      };
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("Device update failed"));
    });
  } finally {
    db.close();
  }
}
