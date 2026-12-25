// Keeps the content of files in a storage that speaks S3. Server only.
//
// The bucket stands in the path, because that form fits all of them:
//   Supabase Storage      https://<project>.storage.supabase.co/storage/v1/s3   region of the project
//   Google Cloud Storage  https://storage.googleapis.com                        region "auto", an HMAC key
//   Amazon S3             https://s3.<region>.amazonaws.com
// The bucket must be private and must exist already.
import { createHash, createHmac } from "node:crypto";
import type { FileStore } from "./file-store.ts";
import { isLocal, readAddress, within, wrongSetting, type StorageSettings } from "./integrations.ts";

const contentKey = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Uint8Array, text: string) => createHmac("sha256", key).update(text).digest();

export type Signer = Readonly<{ region: string; key: string; secret: string }>;

/** Signature V4: the headers to send, with `Authorization`. `url` has no query. */
export function signed(signer: Signer, method: string, url: URL, given: Readonly<Record<string, string>>,
  content: Uint8Array, now: Date): Record<string, string> {
  const time = now.toISOString().replace(/[-:]|\.\d+/g, "");
  const headers: Record<string, string> = { ...given, "x-amz-content-sha256": sha256(content), "x-amz-date": time };
  const all: Record<string, string> = { ...headers, host: url.host };
  const names = Object.keys(all).sort();
  const request = [method, url.pathname, "", ...names.map(name => `${name}:${all[name]}`), "", names.join(";"),
    headers["x-amz-content-sha256"]].join("\n");
  const scope = [time.slice(0, 8), signer.region, "s3", "aws4_request"];
  const key = scope.reduce<string | Uint8Array>(hmac, "AWS4" + signer.secret);
  const signature = hmac(key, ["AWS4-HMAC-SHA256", time, scope.join("/"), sha256(request)].join("\n")).toString("hex");
  headers.Authorization =
    `AWS4-HMAC-SHA256 Credential=${signer.key}/${scope.join("/")},SignedHeaders=${names.join(";")},Signature=${signature}`;
  return headers;
}

// The worker logs the name and the code (jobs.ts): never an address, a key or what is in a file.
const failure = (message: string, code: unknown) =>
  Object.assign(new Error(`The storage ${message}: ${code}`), { name: "StorageError", code });

/** Without the address: fetch says why only in the cause. */
const unanswered = (error: unknown) => {
  const { name, cause } = error as { name: string; cause?: { code?: unknown } };
  return failure("did not answer", cause?.code ?? name);
};

/** `callMs`: all the time that the storage takes for one call. `silenceMs`: between two parts of a get. */
export function createS3Store(settings: StorageSettings, { callMs = 50_000, silenceMs = 20_000 } = {}): FileStore {
  const { region, bucket, key: login, secret } = settings;
  const address = readAddress("SOUQAK_S3_ENDPOINT", settings.endpoint, ["https:", "http:"]);
  // Without https anybody on the way could read the files.
  if (address.protocol === "http:" && !isLocal(address))
    throw wrongSetting("SOUQAK_S3_ENDPOINT", "must start with https://");
  if (address.search || address.hash || address.username || address.password)
    throw wrongSetting("SOUQAK_S3_ENDPOINT", "must be an address only, without a login or a question mark");
  if (!/^[A-Za-z0-9-]+$/.test(region)) throw wrongSetting("SOUQAK_S3_REGION", "is not the name of a region");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(bucket)) throw wrongSetting("SOUQAK_S3_BUCKET", "is not the name of a bucket");
  // fetch would repeat a wrong header, and the key with it, in its error.
  if (!/^[^\s/,]+$/.test(login)) throw wrongSetting("SOUQAK_S3_KEY", "holds a space or another wrong sign");
  if (/\s/.test(secret)) throw wrongSetting("SOUQAK_S3_SECRET", "holds a space");
  const base = `${address.origin}${address.pathname.replace(/\/+$/, "")}/${bucket}/`;

  function place(key: string) {
    if (!contentKey.test(key)) throw Error("Invalid content key");
    return new URL(base + key);
  }

  function call(method: string, url: URL, signal: AbortSignal, content?: Uint8Array): Promise<Response> {
    const headers = signed({ region, key: login, secret }, method, url,
      content ? { "content-type": "application/octet-stream" } : {}, content ?? new Uint8Array(), new Date());
    // Without "identity" something on the way may pack the content, and its length would be wrong.
    // "manual" also keeps the signal: with "error" fetch loses it (see within).
    return fetch(url, { method, headers: { ...headers, "accept-encoding": "identity" }, signal,
      body: content as BodyInit | undefined, redirect: "manual", cache: "no-store" });
  }

  /** What the storage says is wrong, such as NoSuchKey. A server that is no S3 may say 200, and its text may be a file. */
  const problem = async (response: Response) => {
    const said = await response.text();
    return response.ok ? "NOT_S3" : /<Code>(\w{1,64})<\/Code>/.exec(said)?.[1] ?? "";
  };
  /** Also for a server at a wrong address, which may say 200 to everything. */
  const refused = (response: Response, code: string) =>
    failure(response.ok ? "does not answer like S3" : "refused", `${response.status} ${code}`.trim());
  /** A whole call: the limit counts until the answer is read. */
  async function ask(method: string, url: URL, content?: Uint8Array) {
    try {
      return await within(callMs, async signal => {
        const response = await call(method, url, signal, content);
        return { response, code: await problem(response) };
      });
    } catch (error) {
      throw unanswered(error);
    }
  }
  /** S3 says 200 with an ETag when it kept something, and when it gives it back. */
  const kept = (response: Response) => response.status === 200 && response.headers.has("etag");

  return Object.freeze({
    // S3 shows new content only when all of it arrived. Amazon also compares it with the signed SHA-256.
    async put(key: string, content: Uint8Array) {
      const { response, code } = await ask("PUT", place(key), content);
      if (!kept(response)) throw refused(response, code);
    },

    async get(key: string) {
      const url = place(key);
      const stop = new AbortController();
      let left = callMs;
      /** Only the waiting for the storage counts, not a slow person who downloads. */
      async function wait<T>(limit: number, work: () => Promise<T>): Promise<T> {
        const start = performance.now();
        try {
          return await within(Math.min(limit, left), signal => {
            signal.addEventListener("abort", () => stop.abort(signal.reason));
            return work();
          });
        } catch (error) {
          throw (error as Error).name === "StorageError" ? error : unanswered(error);
        } finally {
          left -= performance.now() - start;
        }
      }

      const response = await wait(callMs, async () => {
        const answer = await call("GET", url, stop.signal);
        if (kept(answer)) return answer;
        const code = await problem(answer);
        // A missing bucket is also a 404, but no reason to say that a file is gone.
        if (answer.status === 404 && code === "NoSuchKey") return null;
        throw refused(answer, code);
      });
      if (!response) return null;
      const length = response.headers.get("content-length");
      if (!length || !response.body) {
        stop.abort();
        throw failure("gave no length", "NO_LENGTH");
      }
      const bytes = Number(length);
      const reader = response.body.getReader();
      /** Ends the request, also when fetch does not hear the signal. */
      const leave = () => reader.cancel().catch(() => {});
      let read = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull: controller => wait(silenceMs, async () => {
          const { done, value } = await reader.read();
          if (!done) {
            read += value.length;
            controller.enqueue(value);
          } else if (read === bytes) controller.close();
          else throw failure("broke off", `${read} of ${bytes} bytes`);
        }).catch(error => {
          void leave();
          throw error;
        }),
        cancel: leave,
      });
      return { bytes, stream };
    },

    async delete(key: string) {
      const { response, code } = await ask("DELETE", place(key));
      // Amazon answers 204 for content that is gone already, Google 404.
      if (response.status !== 204 && !(response.status === 404 && code === "NoSuchKey")) throw refused(response, code);
    },
  });
}
