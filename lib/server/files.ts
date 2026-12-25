// Files: upload, list, order, open, replace and delete. Server only.
//
// /api/files/of/{store}/{purpose}/{record}   files of a store
// /api/files/mine/{purpose}/{record}         files of the person
//   Without {record}: the person's drafts, for a form that is not saved yet.
//   GET     { files, history, limits, open }. `open` is false while nobody can upload.
//   POST    one file, as the body itself. Headers: x-file-name (encodeURIComponent), and x-upload-key,
//           a UUID for this file. The same key again never saves a second file. Send one file at a time.
//   PUT     { files: [{ id, revision }] }: the whole order, with drafts to add. The first one is the main one.
// /api/files/{id}
//   GET     the content. Until the virus scan is clean: 409 `waiting` or `refused`, with the file beside it.
//   PUT     { draft, revision }: takes over the content of a draft.
//   DELETE  ?revision=
// ?as={store} names the store the person acts for, when it is not the one in the address.
//
// The database decides who may (db/migrations/2026-12-24-12-shared-files.sql), after the check here. It
// also remembers the key of every content that belongs to no file: begin_upload notes the key, the
// storage takes the content, finish_upload makes the file. Whatever breaks in between, a later
// cleaning deletes the content.
import { createHash, randomUUID } from "node:crypto";
import { permits, shopperActions, shopperPermits, staffActions, staffPermits } from "../membership.ts";
import { isOpen } from "./access-switches.ts";
import { isCommitUnknown, type Query } from "./db.ts";
import { cleanName, inspect, type Content } from "./file-content.ts";
import type { FileServices } from "./file-store.ts";
import type { App, Member, Person } from "./request.ts";
import { failed, readJson, refuse, send, stop, type Result } from "./route.ts";

/** What everyone who may read the file sees of it, before the scan too. */
export type SavedFile = Readonly<{
  id: string;
  purpose: string;
  parentId: string | null;
  name: string;
  mediaType: string;
  bytes: number;
  width: number | null;
  height: number | null;
  scan: "waiting" | "clean" | "refused";
  uploadedAt: string;
  revision: string;
}>;

type Rule = Readonly<{
  ownerKind: "store" | "person";
  maxBytes: number;
  readPermissions: readonly string[];
  writePermissions: readonly string[];
}>;
type Answer = Readonly<Record<string, unknown> & { outcome: string; file?: SavedFile }>;
type Asking = Person | Member;
type Place = readonly [store: string | null, purpose: string, record: string | null];

// An upload is held in memory while its content is checked.
const mostByPerson = 64 * 1024 * 1024;
const mostInAll = 256 * 1024 * 1024;
const held = new Map<string, number>();
// The database gives up on an upload after 10 minutes. The rest of that time is for the storage.
const bodyMs = 5 * 60_000;

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const isFileId = (value: unknown) => typeof value === "string" && value.startsWith("f-") && uuid.test(value.slice(2));
const isRevision = (value: unknown) => typeof value === "string" && /^[1-9][0-9]{0,17}$/.test(value);
const isId = (value: string | null) =>
  value === null || (value.length <= 128 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value));

// Public pictures that belong to store pages and reviews. Pictures of products are not among them.
const storePictures: ReadonlySet<string> = new Set(["store-picture", "review-picture"]);
/** What the database found, no longer public while store pages are closed. */
const withSwitch = (opened: Answer): Answer => opened.public && storePictures.has(opened.file!.purpose) && !isOpen("stores")
  // What is left is the store's own right. Every account holds the shopper names, so they open nothing here.
  ? { ...opened, public: false, permissions: (opened.permissions as string[]).filter(name => !shopperActions.has(name)) }
  : opened;

/** Whether a store asks for pictures that are still closed to it. `owner` is the store they belong to. */
const closedTo = (person: Asking, purpose: string, owner: unknown) => "merchantId" in person
  // The buyer asks without a store, so this never closes their own photos.
  && ((purpose === "return-picture" && !isOpen("returnPhotos"))
    || (purpose === "product-picture" && owner !== person.merchantId && !isOpen("supplierPictures")));

const invalid = (errors: Record<string, string>) => send({ ok: false, code: "invalid", errors });
const busy = () => refuse(503, "busy", undefined, { "Retry-After": "10" });
const signedOut = () => refuse(401, "signed_out");
const missing = () => refuse(404, "missing");

async function ask<T = Answer>(query: Query, sql: string, values: unknown[]): Promise<T> {
  return (await query(sql, values)).rows[0]!.answer as T;
}

// These say what is wrong with the file. Every other outcome is about the person or what is stored.
const misfits = new Set(["too_large", "wrong_type", "too_small"]);

function resultOf(answer: Answer, pick: (answer: Answer) => unknown): Result<unknown> {
  const { outcome, revision } = answer;
  if (outcome === "ok") return { ok: true, value: pick(answer) };
  if (misfits.has(outcome)) return { ok: false, code: "invalid", errors: { file: outcome } };
  return { ok: false, code: outcome, ...(typeof revision === "string" && { revision }) };
}

/** Null when too much is being uploaded already. */
function reserve(accountId: string, bytes: number): (() => void) | null {
  const own = held.get(accountId) ?? 0;
  let all = 0;
  for (const amount of held.values()) all += amount;
  if (own + bytes > mostByPerson || all + bytes > mostInAll) return null;
  held.set(accountId, own + bytes);
  return () => {
    const left = held.get(accountId)! - bytes;
    if (left) held.set(accountId, left);
    else held.delete(accountId);
  };
}

/** The whole body. Null when it breaks off, takes too long or has not the length it promised. */
async function readBody(request: Request, size: number): Promise<Uint8Array | null> {
  const reader = request.body?.getReader();
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(bodyMs)]);
  if (!reader || signal.aborted) return null;
  // This also ends a read that is still waiting.
  const giveUp = () => void reader.cancel().catch(() => {});
  signal.addEventListener("abort", giveUp, { once: true });
  const content = new Uint8Array(size);
  let filled = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return filled === size ? content : null;
      if (filled + value.length > size) {
        giveUp();
        return null;
      }
      content.set(value, filled);
      filled += value.length;
    }
  } catch {
    return null;
  } finally {
    signal.removeEventListener("abort", giveUp);
  }
}

function readHeaders(headers: Headers, { maxBytes }: Rule) {
  const errors: Record<string, string> = {};
  const click = headers.get("x-upload-key") ?? "";
  if (!uuid.test(click)) errors.key = click ? "invalid" : "required";
  let name = "";
  try {
    name = decodeURIComponent(headers.get("x-file-name") ?? "").trim();
    if (!name) errors.name = "required";
  } catch {
    errors.name = "invalid";
  }
  const size = Number(headers.get("content-length"));
  if (!Number.isSafeInteger(size) || size < 1) errors.file = "required";
  else if (size > maxBytes) errors.file = "too_large";
  return Object.keys(errors).length ? { errors } : { click, name, size };
}

/** `services` is null until a storage and a virus scanner are chosen. Nobody can upload before. */
export function createFiles({ who, guest, origin }: App, services: FileServices | null) {
  /** What every address repeats: our own pages only, and somebody who is signed in. */
  async function forPerson(request: Request, methods: readonly string[], store: string | null,
    work: (person: Asking) => Promise<Response>): Promise<Response> {
    const stopped = stop(request, origin, methods);
    if (stopped) return stopped;
    const acting = new URL(request.url).searchParams.get("as") ?? store;
    if (!isId(acting)) return invalid({ as: "invalid" });
    try {
      const person = await (acting === null ? who.person(request.headers) : who.member(request.headers, acting));
      return person ? await work(person) : signedOut();
    } catch (error) {
      return failed(error);
    }
  }

  /** Any one of the names is enough. The database asks again, and there the gate of the purpose too. */
  async function holds(person: Asking, names: readonly string[], headers: Headers): Promise<boolean> {
    const { accountId } = person;
    if (names.some(name => shopperPermits(accountId, name))) return true;
    if ("merchantId" in person && names.some(name => permits({ userId: accountId, merchantId: person.merchantId },
      person.memberships, name, person.merchantId))) return true;
    if (!names.some(name => staffActions.has(name))) return false;
    const staff = await who.staff(headers);
    return staff !== null && names.some(name => staffPermits(staff.granted, name));
  }

  /** Deletes content that belongs to no file. What fails stays noted, and a later cleaning tries again. */
  async function remove({ query }: Person, keys: readonly string[]) {
    try {
      const done = await Promise.allSettled(keys.map(key => services!.store.delete(key)));
      const gone = keys.filter((_, index) => done[index]!.status === "fulfilled");
      await query("SELECT souqak.file_cleaned(key) FROM unnest($1::uuid[]) AS key", [gone]);
      if (gone.length < keys.length) console.error("The storage did not delete:", keys.length - gone.length);
    } catch (error) {
      console.error("Cleaning files failed:", (error as { code?: unknown } | undefined)?.code);
    }
  }

  /** Old drafts, replaced and deleted files, and uploads that never finished. */
  async function clean(person: Person) {
    if (!services) return;
    try {
      const keys = await ask<string[]>(person.query, "SELECT souqak.next_file_cleaning(10) AS answer", []);
      if (keys.length) await remove(person, keys);
    } catch (error) {
      console.error("Cleaning files failed:", (error as { code?: unknown } | undefined)?.code);
    }
  }

  async function upload(request: Request, person: Person, place: Place, rule: Rule): Promise<Response> {
    if (!services) return refuse(503, "closed");
    const given = readHeaders(request.headers, rule);
    if ("errors" in given) return invalid(given.errors!);
    const { click, name, size } = given;
    const release = reserve(person.accountId, size);
    if (!release) return busy();
    try {
      const key = randomUUID();
      const begun = await ask(person.query, "SELECT souqak.begin_upload($1,$2,$3,$4,$5,$6) AS answer",
        [key, click, ...place, size]);
      // The database counts the uploads of all servers together.
      if (begun.outcome === "busy") return busy();
      // Refused, or this click has saved its file already.
      if (begun.outcome !== "ok" || begun.file) return send(resultOf(begun, ({ file }) => file), 201);

      const content = await readBody(request, size);
      const found = content ? inspect(content) : "incomplete";
      if (!content || typeof found === "string") {
        await remove(person, [key]);
        return invalid({ file: found as string });
      }
      // After a failure the storage may still take it later, so the key stays noted for the cleaning.
      await services.store.put(key, content);
      const id = `f-${randomUUID()}`;
      const saved = await finish(person, [key, click, ...place, id], content, found, cleanName(name, found.mediaType));
      // Refused after all, or a double click was faster.
      if (saved.file?.id !== id) await remove(person, [key]);
      await clean(person);
      return send(resultOf(saved, ({ file }) => file), 201);
    } finally {
      release();
    }
  }

  async function finish(person: Person, values: unknown[], content: Uint8Array, found: Content, name: string) {
    const sha256 = createHash("sha256").update(content).digest("hex");
    try {
      return await ask(person.query, "SELECT souqak.finish_upload($1,$2,$3,$4,$5,$6,$7::jsonb) AS answer",
        [...values, JSON.stringify({ ...found, name, bytes: content.length, sha256 })]);
    } catch (error) {
      // Saved or not, nobody knows: the content stays. If it was not saved, its key is still noted.
      if (!isCommitUnknown(error)) await remove(person, [values[0] as string]);
      throw error;
    }
  }

  async function arrange(request: Request, person: Person, place: Place): Promise<Response> {
    const input = await readJson(request);
    if (input instanceof Response) return input;
    const files = (Array.isArray(input.files) ? input.files : [null]) as ({ id?: unknown; revision?: unknown } | null)[];
    const ids = files.map(file => file?.id);
    if (!ids.every(isFileId) || new Set(ids).size < ids.length || !files.every(file => isRevision(file?.revision))) {
      return invalid({ files: "invalid" });
    }
    const arranged = await ask(person.query, "SELECT souqak.arrange_files($1,$2,$3,$4,$5::bigint[]) AS answer",
      [...place, ids, files.map(file => file!.revision)]);
    return send(resultOf(arranged, answer => ({ files: answer.files })));
  }

  async function show(request: Request, opened: Answer): Promise<Response> {
    const { name, mediaType, id, bytes } = opened.file!;
    const headers: Record<string, string> = {
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
      // Unpublishing takes a picture back, so the browser asks again each time.
      "Cache-Control": opened.public ? "public, no-cache" : "private, no-store",
    };
    if (opened.public) {
      headers.ETag = `"${opened.sha256}"`;
      if (request.headers.get("if-none-match")?.includes(headers.ETag))
        return new Response(null, { status: 304, headers });
    }
    if (!services) return refuse(503, "closed");
    const content = await services.store.get(opened.storageKey as string);
    if (!content) {
      console.error("The content of a file is missing:", id);
      return refuse(503, "unavailable");
    }
    // Not what was uploaded and scanned.
    if (content.bytes !== bytes) {
      await content.stream.cancel();
      console.error("The content of a file has another length than at its upload:", id);
      return refuse(503, "unavailable");
    }
    const kept = encodeURIComponent(name).replace(/['()*]/g, sign => `%${sign.charCodeAt(0).toString(16)}`);
    return new Response(content.stream, { headers: {
      ...headers,
      "Content-Type": mediaType,
      "Content-Length": String(content.bytes),
      // A PDF can hold programs, so it is saved and never runs inside our own address.
      "Content-Disposition": `${mediaType.startsWith("image/") ? "inline" : "attachment"}; filename*=UTF-8''${kept}`,
    } });
  }

  /** The files at one record, or without a record the person's drafts. `store` is null for a person's own. */
  async function box(request: Request, store: string | null, purpose: string, record: string | null) {
    if (![store, purpose, record].every(isId)) return missing();
    const { method, headers } = request;
    return forPerson(request, record === null ? ["GET", "POST"] : ["GET", "POST", "PUT"], store, async person => {
      const rule = await ask<Rule | null>(person.query, "SELECT souqak.file_limits($1) AS answer", [purpose]);
      if (!rule || (rule.ownerKind === "store") !== (store !== null) || closedTo(person, purpose, store)) return missing();
      const { ownerKind: _, readPermissions, writePermissions, ...limits } = rule;
      if (!await holds(person, method === "GET" && record !== null ? readPermissions : writePermissions, headers))
        return refuse(403, "denied");
      const place: Place = [store, purpose, record];
      if (method === "POST") return upload(request, person, place, rule);
      if (method === "PUT") return arrange(request, person, place);
      const read = await ask(person.query, "SELECT souqak.read_files($1,$2,$3) AS answer", [...place]);
      return send(resultOf(read, ({ files, history }) => ({ files, history, limits, open: services !== null })));
    });
  }

  /** One file by its ID. */
  async function file(request: Request, id: string): Promise<Response> {
    if (!isFileId(id)) return missing();
    const { method, headers } = request;
    const open = async (query: Query) => withSwitch(await ask(query, "SELECT souqak.open_file($1) AS answer", [id]));
    if (method === "GET") {
      // A public picture is for everyone, also for next/image, whose own request has no headers at all.
      try {
        const opened = await open(guest);
        if (opened.outcome === "ok" && opened.public) return await show(request, opened);
      } catch (error) {
        return failed(error);
      }
    }
    return forPerson(request, ["GET", "PUT", "DELETE"], null, async person => {
      if (method === "GET") {
        const opened = await open(person.query);
        // "missing" in both cases, so that the answer never tells that a file exists.
        if (opened.outcome === "missing" || (!opened.public && closedTo(person, opened.file!.purpose, opened.store))
          || !(opened.public || await holds(person, opened.permissions as string[], headers))) return missing();
        return opened.outcome === "ok" ? show(request, opened) : refuse(409, opened.outcome, { file: opened.file });
      }

      const input = method === "PUT" ? await readJson(request)
        : { revision: new URL(request.url).searchParams.get("revision") ?? undefined };
      if (input instanceof Response) return input;
      const { revision, draft } = input as { revision?: unknown; draft?: unknown };
      const errors: Record<string, string> = {};
      if (!isRevision(revision)) errors.revision = revision === undefined ? "required" : "invalid";
      if (method === "PUT" && !isFileId(draft)) errors.draft = draft === undefined ? "required" : "invalid";
      if (Object.keys(errors).length) return invalid(errors);

      const rule = await ask<Rule | null>(person.query,
        "SELECT souqak.file_limits(souqak.open_file($1) #>> '{file,purpose}') AS answer", [id]);
      if (!rule) return missing();
      if (!await holds(person, rule.writePermissions, headers)) return refuse(403, "denied");
      const changed = method === "PUT"
        ? await ask(person.query, "SELECT souqak.replace_file($1,$2::bigint,$3) AS answer", [id, revision, draft])
        : await ask(person.query, "SELECT souqak.delete_file($1,$2::bigint) AS answer", [id, revision]);
      if (changed.outcome === "ok") await clean(person);
      return send(resultOf(changed, answer => answer.file ?? null));
    });
  }

  return Object.freeze({ box, file });
}
