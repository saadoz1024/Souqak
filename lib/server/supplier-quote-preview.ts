import { createHash } from "node:crypto";
import { localSupplierPreviewSession } from "../dashboard-server.ts";
import type { QuotePreview } from "../supplier-quote-preview-contract.ts";
import { createSupplierQuoteCalculator } from "./supplier-quote.ts";
import { readSupplierPreviewQuote } from "./supplier-quote-preview-fixture.ts";

const instanceHeader = "X-Session-Instance";
const noStore = { "Cache-Control": "no-store" };
const revisionPattern = /^[a-f0-9]{64}$/;

function failure(status = "unavailable", code = 403) {
  return Response.json({ status }, { status: code, headers: noStore });
}

async function readBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let body = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(body + decoder.decode());
      size += value.byteLength;
      if (size > 4096) return null;
      body += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function readInput(input: unknown) {
  if (!input || typeof input !== "object" || Object.getPrototypeOf(input) !== Object.prototype) return null;
  const { quoteId, revision, edits } = input as Record<string, unknown>;
  if (typeof quoteId !== "string" || !/^[a-z0-9-]{1,64}$/.test(quoteId)
    || !Object.keys(input).every(key => key === "quoteId" || key === "revision" || key === "edits")
    || (Object.hasOwn(input, "revision") && (typeof revision !== "string" || !revisionPattern.test(revision)))
    || (Object.hasOwn(input, "edits") && (!Array.isArray(edits) || typeof revision !== "string"))) return null;
  return { quoteId, revision, edits };
}

export async function supplierQuotePreview(request: Request) {
  const started = localSupplierPreviewSession(request);
  if (!started) return failure();
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return failure("invalid", 415);
  }
  const expected = request.headers.get(instanceHeader);
  if (expected !== null && expected !== started.instance) return failure();

  const raw = await readBody(request);
  const currentSession = () => {
    const session = localSupplierPreviewSession(request);
    return session && session.instance === started.instance
      && session.accountId === started.accountId && session.merchantId === started.merchantId
      && session.expires === started.expires ? session : null;
  };
  const session = currentSession();
  if (!session) return failure();
  const input = readInput(raw);
  if (!input) return failure("invalid", 400);
  const { quoteId, edits } = input;
  if (input.revision !== undefined && expected === null) return failure();

  const source = readSupplierPreviewQuote(session, quoteId);
  if (!source) return failure();
  const revision = createHash("sha256")
    .update(JSON.stringify([quoteId, source.current.selection.membershipVersion, source.lines]))
    .digest("hex");
  if (input.revision !== undefined && input.revision !== revision) return failure();

  const result = createSupplierQuoteCalculator(() => source.current)({ edits: edits ?? [] });
  const final = currentSession();
  const remaining = final ? final.expires - Date.now() : 0;
  if (!final || remaining <= 0 || result.status === "denied") return failure();
  if (result.status === "invalid") return failure("invalid", 400);
  if (result.status === "overflow") return failure("overflow", 422);
  const preview: QuotePreview = {
    quoteId,
    lines: source.lines,
    revision,
    result: result.status === "calculated" ? result : { status: "missing-price" },
  };
  return Response.json(preview, {
    headers: {
      ...noStore,
      [instanceHeader]: final.instance,
      "X-Session-Remaining-Ms": String(remaining),
    },
  });
}
