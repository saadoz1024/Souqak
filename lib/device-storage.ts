import { restore } from "./basket.ts";
import type { Product } from "./catalog.ts";
import {
  hasStoredEdits,
  pendingForClear,
  reconcile,
  retire,
  stageEdit,
  withClearReceipts,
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

/** Takes products out in one step, also those that the list does not have. `saved`: out of the favourites too. */
export type Drop = { drop: string[]; saved: boolean };
function without(raw: string, { drop, saved }: Drop) {
  const device = JSON.parse(raw), out = new Set(drop);
  return JSON.stringify({
    ...device,
    items: Object.fromEntries(Object.entries(device.items).filter(([slug]) => !out.has(slug))),
    saved: saved ? device.saved.filter((slug: string) => !out.has(slug)) : device.saved,
    revision: crypto.randomUUID(),
  });
}

// Unlike separate localStorage calls in different renderers, one IndexedDB
// read/write transaction observes every previous committed increment.
export async function accessDevice(
  products: Product[],
  change?: "clear" | Drop | ((raw: string | null) => string | null),
  tickets: string[] = [],
): Promise<string | null> {
  return (await transactDevice(products, change, tickets)).raw;
}

async function transactDevice(
  products: Product[],
  change?:
    | "clear"
    | { basketRevision: string }
    | Drop
    | ((raw: string | null) => string | null),
  tickets: string[] = [],
): Promise<{ raw: string | null; cleared: boolean }> {
  const legacy = localStorage.getItem(key);
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction("guest", "readwrite");
      const store = transaction.objectStore("guest");
      const read = store.get(key);
      let result: string | null = null;
      let invalidLegacy = false;
      let cleared = false;
      let canceled: string[] = [];
      let legacyToRestore: string | null = null;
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
          const clearAll = change === "clear";
          if (
            clearAll ||
            (typeof change === "object" && "basketRevision" in change && previous === change.basketRevision)
          ) {
            // Exercise removal permission without touching an existing value.
            if (clearAll && localStorage.getItem(key) === null)
              localStorage.removeItem(key);
            // Snapshot while writing. A ticket staged after this point is
            // independent, even if it arrives before oncomplete.
            canceled = pendingForClear(!clearAll);
            const device = clearAll ? { saved: [] } : JSON.parse(previous!);
            // Store cancellation receipts with the clear so another tab
            // cannot replay a ticket before Web Storage cleanup finishes.
            result = withClearReceipts(
              JSON.stringify({
                ...device,
                items: {},
                revision: crypto.randomUUID(),
              }),
              clearAll ? null : previous,
              canceled,
            );
            cleared = true;
          } else if (typeof change === "object" && "drop" in change) {
            result = previous && without(previous, change);
          } else {
            result = reconcile(
              previous,
              products,
              tickets,
              typeof change === "function" ? change : undefined,
            );
          }
          // A malformed import must remain a failed read until a real edit
          // or clear commits. Never turn it into a successful empty read.
          if (
            result !== previous ||
            (read.result === undefined && previous !== null)
          ) {
            const write = store.put(result, key);
            if (clearAll) {
              write.onsuccess = () => {
                try {
                  const current = localStorage.getItem(key);
                  if (current === null) return;
                  if (current !== legacy) {
                    transaction.abort();
                    return;
                  }
                  // Wait for the final request to succeed. If removal fails,
                  // the transaction can still abort without clearing IndexedDB.
                  legacyToRestore = current;
                  localStorage.removeItem(key);
                  if (localStorage.getItem(key) !== null) transaction.abort();
                } catch {
                  transaction.abort();
                }
              };
            }
          }
        } catch {
          transaction.abort();
        }
      };
      transaction.oncomplete = () => {
        const retired = [...tickets, ...canceled];
        retire(retired);
        if (change === "clear") {
          try {
            if (localStorage.getItem(key) !== null || hasStoredEdits(retired))
              throw new Error("Web Storage still contains device data");
          } catch {
            // IndexedDB is already cleared, but the device wipe is incomplete.
            reject(new Error("Device cleanup incomplete"));
            return;
          }
        }
        if (invalidLegacy && result === null)
          reject(new Error("Unreadable previous basket"));
        else resolve({ raw: result, cleared });
      };
      transaction.onabort = () => {
        try {
          // Keep a replacement written while the clear was in flight.
          if (legacyToRestore !== null && localStorage.getItem(key) === null)
            localStorage.setItem(key, legacyToRestore);
        } catch {
          reject(
            new Error(
              "Device clear aborted and legacy basket could not be restored",
            ),
          );
          return;
        }
        reject(transaction.error ?? new Error("Device update failed"));
      };
    });
  } finally {
    db.close();
  }
}

export async function clearBasketAtRevision(
  products: Product[],
  expected: string,
) {
  return transactDevice(products, { basketRevision: expected });
}
