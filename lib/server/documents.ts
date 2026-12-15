import type { MerchantData } from "../merchant.ts";
import { storageAccess } from "../storage.ts";
import { createActorResolver } from "./actor.ts";
import type { SessionResolver } from "./auth.ts";

export type Parent = { kind: "order" | "request"; id: string };
export type Metadata = { mediaType: string; bytes: number; expiresAt: number; retainUntil: number };
type Reference = Metadata & {
  merchantId: string;
  parent: Parent;
  state: "pending" | "clean" | "failed" | "revoked";
};

const media = new Set(["application/pdf", "image/png", "image/jpeg"]);

// Accept only the four data fields. Snapshot before any asynchronous work.
export function parseMetadata(input: Metadata, now: number): Metadata | null {
  if (!input || typeof input !== "object" || Reflect.ownKeys(input).length !== 4
    || !["mediaType", "bytes", "expiresAt", "retainUntil"].every(key =>
      Object.getOwnPropertyDescriptor(input, key)?.writable !== undefined)) return null;
  const { mediaType, bytes, expiresAt, retainUntil } = input;
  if (!media.has(mediaType) || !Number.isSafeInteger(bytes) || bytes < 1 || bytes > 5242880
    || !Number.isSafeInteger(now) || now < 0 || !Number.isSafeInteger(expiresAt)
    || !Number.isSafeInteger(retainUntil) || expiresAt <= now || retainUntil < expiresAt) return null;
  return { mediaType, bytes, expiresAt, retainUntil };
}

function action(parent: Parent) {
  return parent.kind === "order" ? "supplier.document.read" : "factory.attachment.read";
}

function bound(data: MerchantData, merchantId: string, parent: Parent, id: string) {
  if (parent?.kind !== "order" && parent?.kind !== "request") return false;
  const files = data.files.filter(file => file.id === id);
  const rows = parent.kind === "order" ? data.orders : data.requests;
  const matches = rows.filter(row => row.id === parent.id && row.merchantId === merchantId);
  return files.length === 1 && matches.length === 1
    && storageAccess(action(parent), files[0]!, { merchantId, id: parent.id, kind: parent.kind }) === "private";
}

/** Local fixture only. Keep mutation capabilities on the trusted processing side. */
export function createDocuments(auth: SessionResolver, source: () => MerchantData, clock: () => number) {
  const records = new Map<string, Reference>();
  const used = new Set<string>();
  let last = 0;
  function now() {
    const time = clock();
    if (!Number.isSafeInteger(time) || time < last) throw new RangeError("Invalid fixture clock");
    last = time;
    return time;
  }

  // Bind against the very snapshot J2 uses for selection and authorization.
  const actors = createActorResolver(auth, () => {
    const data = source();
    const files = data.files.filter(file => {
      const ref = records.get(file.id);
      return ref && bound(data, ref.merchantId, ref.parent, file.id);
    });
    return { ...data, files };
  });

  function insert(merchantId: string, parent: Parent, id: string, meta: Metadata) {
    if (used.has(id) || !bound(source(), merchantId, parent, id)) return false;
    const parsed = parseMetadata(meta, now());
    if (!parsed) return false;
    used.add(id);
    records.set(id, { merchantId, parent: { kind: parent.kind, id: parent.id },
      ...parsed, state: "pending" });
    return true;
  }

  function finish(id: string, scan: "clean" | "failed") {
    const ref = records.get(id);
    if (!ref || ref.state !== "pending" || now() >= ref.expiresAt
      || (scan !== "clean" && scan !== "failed")
      || !bound(source(), ref.merchantId, ref.parent, id)) return false;
    ref.state = scan;
    return true;
  }

  function revoke(id: string) {
    const ref = records.get(id);
    if (!ref || ref.state === "revoked") return false;
    ref.state = "revoked";
    return true;
  }

  function prune() {
    const time = now();
    const before = records.size;
    for (const [id, ref] of records) if (time >= ref.retainUntil) records.delete(id);
    return before - records.size;
  }

  function read(session: string, generation: unknown, parent: Parent, id: string) {
    const ref = records.get(id);
    if (!ref || ref.state !== "clean" || now() >= ref.expiresAt
      || ref.parent.kind !== parent?.kind || ref.parent.id !== parent.id
      || !actors.dispatch(session, generation, { action: action(ref.parent), id })) return null;
    return { id, mediaType: ref.mediaType, bytes: ref.bytes };
  }

  function list(session: string, generation: unknown, parent: Parent) {
    const items = [];
    for (const id of records.keys()) {
      const item = read(session, generation, parent, id);
      if (item) items.push(item);
    }
    return items;
  }

  return { select: actors.select, insert, finish, revoke, prune, list, read };
}
