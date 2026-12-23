import { forAccount } from "./for-account.ts";

export type DocumentsScreen =
  /** home: there is nothing to send, and Home says why. unfinished: the vendor's details are not complete. */
  | { kind: "closed" | "failed" | "denied" | "signed_out" | "home" | "sent" | "unfinished" }
  | { kind: "refused"; account: string; reason: string | null }
  | { kind: "open"; account: string; application: { id: string; revision: string; reason: string | null } };

export type Document = { id: string; name: string; mediaType: string; bytes: number; scan: "waiting" | "clean" | "refused"; revision: string };
export type Limits = { mediaTypes: string[]; maxBytes: number; maxTotalBytes: number | null };
/** `kept` belong to the application, `drafts` were uploaded and not sent yet. `open` is false while nobody can upload. */
export type Box = { open: boolean; limits: Limits; kept: Document[]; drafts: Document[] };

/** What the server answered. `fields` names what was wrong. */
export type Failure = { ok: false; code: string; fields: Record<string, string> };
export type Answer<T> = { ok: true; value: T } | Failure;
export type Send = (address: string, init: RequestInit) => Promise<Response>;

const drafts = "/api/files/mine/application-document";
const failure = (code: string, fields: Record<string, string> = {}): Failure => ({ ok: false, code, fields });

function readFailure(status: number, body: unknown): Failure {
  const { error, fields } = (body ?? {}) as { error?: unknown; fields?: Record<string, string> };
  // Without an answer of ours, as from a proxy, nobody knows whether it was saved.
  return failure(typeof error === "string" ? error : status >= 500 || status < 400 ? "unconfirmed" : "failed", fields);
}

export async function call<T>(send: Send, account: string, address: string, method: string, body?: unknown): Promise<Answer<T>> {
  try {
    const response = await send(address, { method, credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(20_000),
      headers: { ...(body !== undefined && { "Content-Type": "application/json" }), ...forAccount(account) },
      ...(body !== undefined && { body: JSON.stringify(body) }) });
    const read = await response.json().catch(() => null) as { result?: T } | null;
    return response.ok && read && "result" in read ? { ok: true, value: read.result as T } : readFailure(response.status, read);
  } catch {
    return failure("unconfirmed");
  }
}

export async function readBox(account: string, application: string, send: Send = fetch): Promise<Answer<Box>> {
  type Files = { files: Document[]; limits: Limits; open: boolean };
  const [kept, loose] = await Promise.all([drafts + "/" + application, drafts].map(address => call<Files>(send, account, address, "GET")));
  if (!kept.ok) return kept;
  if (!loose.ok) return loose;
  return { ok: true, value: { open: loose.value.open, limits: loose.value.limits, kept: kept.value.files, drafts: loose.value.files } };
}

type Saved = { revision: string; status: string };
/** Makes the documents of the application exactly these. */
export const saveDocuments = (account: string, application: string, revision: string, ids: string[], send: Send = fetch) =>
  call<Saved>(send, account, "/api/applications/" + application, "POST", { action: "save", revision, step: "documents", value: ids });
export const sendApplication = (account: string, application: string, revision: string, send: Send = fetch) =>
  call<Saved>(send, account, "/api/applications/" + application, "POST", { action: "send", revision });
export const deleteDraft = (account: string, { id, revision }: Document, send: Send = fetch) =>
  call<null>(send, account, `/api/files/${id}?revision=${revision}`, "DELETE");
export const startAgain = (account: string, send: Send = fetch) => call<Saved>(send, account, "/api/applications/again", "POST", {});

/** One file. Only this way of sending tells how far it is. The same key again never saves a second file. */
export function upload(account: string, file: File, key: string, progress: (percent: number) => void): Promise<Answer<Document>> {
  return new Promise(done => {
    const request = new XMLHttpRequest();
    request.open("POST", drafts);
    request.timeout = 5 * 60_000;
    for (const [name, value] of Object.entries({ "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name), "X-Upload-Key": key, ...forAccount(account) }))
      request.setRequestHeader(name, value);
    request.upload.onprogress = ({ loaded, total }) => progress(total ? Math.floor(loaded / total * 100) : 0);
    request.onload = () => {
      let body: { result?: Document } | null = null;
      try { body = JSON.parse(request.responseText); } catch { /* Not an answer of ours. */ }
      done(request.status < 300 && body?.result?.id ? { ok: true, value: body.result } : readFailure(request.status, body));
    };
    request.onerror = request.ontimeout = request.onabort = () => done(failure("unconfirmed"));
    request.send(file);
  });
}
