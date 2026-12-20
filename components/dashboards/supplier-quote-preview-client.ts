import type { PreviewEdit, QuotePreview } from "../../lib/supplier-quote-preview-contract.ts";

const maxHalalas = BigInt(Number.MAX_SAFE_INTEGER);
const instanceHeader = "X-Session-Instance";

function normalize(value: string) {
  return value.trim()
    .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace("٫", ".");
}

export function sarToHalalas(value: string): number | null {
  const match = /^(\d{1,16})(?:\.(\d{1,2}))?$/.exec(normalize(value));
  if (!match) return null;
  const halalas = BigInt(match[1]) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
  return halalas <= maxHalalas ? Number(halalas) : null;
}

export function quoteQuantity(value: string): number | null {
  const digits = normalize(value);
  if (!/^\d{1,16}$/.test(digits)) return null;
  const quantity = Number(digits);
  return Number.isSafeInteger(quantity) && quantity > 0 ? quantity : null;
}

export function halalasToSar(value: number) {
  const halalas = BigInt(value);
  return String(halalas / 100n) + "." + String(halalas % 100n).padStart(2, "0");
}

type Reply =
  | { status: "ready"; preview: QuotePreview; expiresAt: number }
  | { status: "unavailable" | "failed" | "invalid" | "overflow" | "superseded" };

function integer(value: number, min = 0) {
  return Number.isSafeInteger(value) && value >= min && !Object.is(value, -0);
}

function validPreview(preview: QuotePreview, quoteId: string) {
  if (preview?.quoteId !== quoteId || !/^[a-f0-9]{64}$/.test(preview.revision)
    || !Array.isArray(preview.lines) || !preview.lines.length
    || !preview.lines.every(line => line && typeof line.id === "string"
      && typeof line.label?.ar === "string" && typeof line.label.en === "string"
      && integer(line.quantity, 1) && (line.unitPriceHalalas === null || integer(line.unitPriceHalalas))
      && typeof line.quantityEditable === "boolean" && typeof line.unitPriceEditable === "boolean")) return false;
  const ids = new Set(preview.lines.map(line => line.id));
  if (ids.size !== preview.lines.length) return false;
  const { result } = preview;
  return result?.status === "missing-price" || (result?.status === "calculated"
    && integer(result.totalHalalas) && Array.isArray(result.lines) && result.lines.length === ids.size
    && result.lines.every(line => line && ids.delete(line.id) && integer(line.quantity, 1)
      && integer(line.unitPriceHalalas) && integer(line.lineTotalHalalas)));
}

export function createSupplierPreviewClient(
  quoteId: string,
  send: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  let scope: { instance: string; revision: string; expiresAt: number } | undefined;
  let pending: AbortController | undefined;

  function clear() {
    scope = undefined;
    pending?.abort();
    pending = undefined;
  }

  async function request(edits: PreviewEdit[] | undefined, bound: boolean): Promise<Reply> {
    const expected = scope;
    const started = Date.now();
    if ((bound && !expected) || (expected && started >= expected.expiresAt)) {
      clear();
      return { status: "unavailable" };
    }
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    const reject = (status: "unavailable" | "failed"): Reply => {
      if (pending !== controller) return { status: "superseded" };
      clear();
      return { status };
    };

    try {
      const headers = new Headers({ "Content-Type": "application/json" });
      if (expected) headers.set(instanceHeader, expected.instance);
      const response = await send("/api/supplier/quote-preview", {
        method: "POST",
        headers,
        cache: "no-store",
        credentials: "same-origin",
        redirect: "error",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        body: JSON.stringify({ quoteId, revision: expected?.revision, edits }),
      });
      if (pending !== controller) return { status: "superseded" };
      if (response.status === 403 || (expected && Date.now() >= expected.expiresAt)) {
        return reject("unavailable");
      }
      if (edits && response.status === 400) return { status: "invalid" };
      if (edits && response.status === 422) return { status: "overflow" };
      if (response.status !== 200) return reject("failed");

      const preview = await response.json() as QuotePreview;
      if (pending !== controller) return { status: "superseded" };
      const instance = response.headers.get(instanceHeader);
      const remaining = Number(response.headers.get("X-Session-Remaining-Ms"));
      if (!instance || !/^[a-f0-9]{32}$/.test(instance)
        || !Number.isSafeInteger(remaining) || remaining <= 0 || remaining > 4 * 60 * 60 * 1000
        || !validPreview(preview, quoteId)) return reject("failed");
      const expiresAt = Math.min(expected?.expiresAt ?? Infinity, started + remaining);
      if (Date.now() >= expiresAt || (expected && (expected.instance !== instance || expected.revision !== preview.revision))) {
        return reject("unavailable");
      }
      scope = { instance, revision: preview.revision, expiresAt };
      return { status: "ready", preview, expiresAt };
    } catch {
      return reject("failed");
    } finally {
      if (pending === controller) pending = undefined;
    }
  }

  return {
    request: (edits?: PreviewEdit[]) => request(edits, edits !== undefined),
    revalidate: () => request(undefined, true),
    clear,
  };
}
