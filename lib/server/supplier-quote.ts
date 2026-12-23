const calculatePermission = "supplier.quote.calculate";

type AccountScope = Readonly<{ accountId: string; merchantId: string }>;
type QuoteScope = AccountScope & Readonly<{ quoteId: string }>;

type SourceLine = QuoteScope & Readonly<{
  id: string;
  quantity: unknown;
  unitPriceHalalas?: unknown;
  quantityEditable: unknown;
  unitPriceEditable: unknown;
}>;

type CurrentQuote = Readonly<{
  selection: QuoteScope & Readonly<{ accountActive: boolean; membershipVersion: string }>;
  grant: (AccountScope & Readonly<{
    area: string;
    active: boolean;
    membershipVersion: string;
    permission?: string;
  }>) | null;
  quote: (QuoteScope & Readonly<{ source: string; lines: readonly SourceLine[] }>) | null;
}>;

type Edit = { quantity?: number; unitPriceHalalas?: number };
type QuoteLine = { id: string; quantity: number; unitPriceHalalas?: number | null };
type PricedLine = QuoteLine & { unitPriceHalalas: number };
type CalculatedLine = PricedLine & { lineTotalHalalas: number };
type Calculation =
  | { status: "missing-price" | "overflow" }
  | { status: "calculated"; lines: CalculatedLine[]; totalHalalas: number };
type Result = Calculation | { status: "denied" | "invalid" };

function isId(value: unknown): value is string {
  return typeof value === "string" && /^\S+$/.test(value);
}

function isHalalas(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value)
    && value >= 0 && !Object.is(value, -0);
}

function isQuantity(value: unknown): value is number {
  return isHalalas(value) && value > 0;
}

function matchesAccount(record: AccountScope, scope: AccountScope): boolean {
  return record.accountId === scope.accountId && record.merchantId === scope.merchantId;
}

function matchesQuote(record: QuoteScope, scope: QuoteScope): boolean {
  return matchesAccount(record, scope) && record.quoteId === scope.quoteId;
}

function scopedLines(current: CurrentQuote | null): Map<string, SourceLine> | null {
  if (!current) return null;
  const { selection, grant, quote } = current;
  if (!selection || selection.accountActive !== true || !isId(selection.accountId)
    || !isId(selection.merchantId) || !isId(selection.quoteId) || !isId(selection.membershipVersion)
    || !grant || grant.active !== true || grant.area !== "supplier"
    || grant.permission !== calculatePermission || !matchesAccount(grant, selection)
    || grant.membershipVersion !== selection.membershipVersion
    || !quote || quote.source !== "synthetic" || !matchesQuote(quote, selection)
    || !Array.isArray(quote.lines) || quote.lines.length === 0) return null;

  const lines = new Map<string, SourceLine>();
  for (const line of quote.lines) {
    if (!line || !matchesQuote(line, selection) || !isId(line.id) || lines.has(line.id)
      || typeof line.quantityEditable !== "boolean" || typeof line.unitPriceEditable !== "boolean") return null;
    lines.set(line.id, line);
  }
  return lines;
}

// Restrict edits to plain data fields, including when called outside a JSON parser.
function readFields(input: unknown, allowed: readonly string[]): Map<string, unknown> | null {
  if (!input || typeof input !== "object") return null;
  const prototype = Object.getPrototypeOf(input);
  if (prototype !== Object.prototype && prototype !== null) return null;

  const fields = new Map<string, unknown>();
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== "string" || !allowed.includes(key)) return null;
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor?.enumerable || !("value" in descriptor)) return null;
    fields.set(key, descriptor.value);
  }
  return fields;
}

function readEdits(input: unknown): Map<string, Edit> | null {
  const raw = readFields(input, ["edits"])?.get("edits");
  if (!Array.isArray(raw) || Object.getPrototypeOf(raw) !== Array.prototype
    || Reflect.ownKeys(raw).length !== raw.length + 1) return null;

  const edits = new Map<string, Edit>();
  for (let index = 0; index < raw.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(raw, String(index));
    if (!descriptor?.enumerable || !("value" in descriptor)) return null;
    const fields = readFields(descriptor.value, ["lineId", "quantity", "unitPriceHalalas"]);
    const id = fields?.get("lineId");
    if (!fields || !isId(id) || edits.has(id) || fields.size < 2) return null;

    const edit: Edit = {};
    if (fields.has("quantity")) {
      const quantity = fields.get("quantity");
      if (!isQuantity(quantity)) return null;
      edit.quantity = quantity;
    }
    if (fields.has("unitPriceHalalas")) {
      const price = fields.get("unitPriceHalalas");
      if (!isHalalas(price)) return null;
      edit.unitPriceHalalas = price;
    }
    edits.set(id, edit);
  }
  return edits;
}

/** The one calculation of quote lines. A missing price is reported, never counted as zero. */
export function calculateQuoteLines(source: readonly QuoteLine[]): Calculation {
  const priced = source.filter((line): line is PricedLine => line.unitPriceHalalas != null);
  // An incomplete quote must report its missing price regardless of line order.
  if (priced.length !== source.length) return { status: "missing-price" };

  const lines: CalculatedLine[] = [];
  let totalHalalas = 0;
  for (const { id, quantity, unitPriceHalalas } of priced) {
    const lineTotalHalalas = quantity * unitPriceHalalas;
    totalHalalas += lineTotalHalalas;
    if (!Number.isSafeInteger(lineTotalHalalas) || !Number.isSafeInteger(totalHalalas)) return { status: "overflow" };
    lines.push({ id, quantity, unitPriceHalalas, lineTotalHalalas });
  }
  return { status: "calculated", lines, totalHalalas };
}

/** Server composition only. Read a fresh, coherent snapshot of the session's intended
 * quote, current supplier grant and synthetic source lines on every call. The reader
 * takes no request values. Keep it synchronous so evaluation uses that snapshot. */
export function createSupplierQuoteCalculator(readCurrent: () => CurrentQuote | null) {
  return (input: unknown): Result => {
    try {
      const source = scopedLines(readCurrent());
      if (!source) return { status: "denied" };

      const edits = readEdits(input);
      if (!edits) return { status: "invalid" };

      for (const [id, edit] of edits) {
        const line = source.get(id);
        if (!line || (edit.quantity !== undefined && line.quantityEditable !== true)
          || (edit.unitPriceHalalas !== undefined && line.unitPriceEditable !== true)) return { status: "denied" };
      }

      const lines: QuoteLine[] = [];
      for (const [id, line] of source) {
        if (!isQuantity(line.quantity)
          || (line.unitPriceHalalas != null && !isHalalas(line.unitPriceHalalas))) return { status: "invalid" };

        const edit = edits.get(id);
        lines.push({
          id,
          quantity: edit?.quantity ?? line.quantity,
          unitPriceHalalas: edit?.unitPriceHalalas ?? line.unitPriceHalalas,
        });
      }
      return calculateQuoteLines(lines);
    } catch {
      return { status: "denied" };
    }
  };
}
