import { permits } from "../membership.ts";
import { call, invalid, record, refuse, unexpected } from "./own-records.ts";
import { firstDay, validateProductSearch, type Actor } from "./products.ts";
import { failed, readJson, refuse as reply, send, stop } from "./route.ts";

const rights = ["vendor.order.read", "vendor.catalog.read", "vendor.catalog.export"] as const;

export function mayExportProducts({ accountId, merchantId, memberships }: Actor) {
  return rights.every(right => permits({ userId: accountId, merchantId }, memberships, right, merchantId));
}

type ExportRow = {
  number: string;
  nameAr: string;
  nameEn: string;
  priceMinor: string;
  currency: string;
  status: string;
};

async function exportProducts(actor: Actor, input: Record<string, unknown>, now: number) {
  const { mode, filters, numbers } = input;
  if (mode !== "filtered" && mode !== "selected") return invalid({ mode: "invalid" });
  const extra = unexpected(input, ["mode", mode === "filtered" ? "filters" : "numbers"]);
  if (extra.length) return invalid(Object.fromEntries(extra));
  if (!mayExportProducts(actor)) return refuse("denied");

  let values: unknown[];
  if (mode === "selected") {
    if (!Array.isArray(numbers) || numbers.length < 1 || numbers.length > 100
      || numbers.some(number => !Number.isSafeInteger(number) || number < 1)
      || new Set(numbers).size !== numbers.length) return invalid({ numbers: "invalid" });
    values = [numbers, null, null, null];
  } else {
    const given = record(filters);
    if (!given) return invalid({ filters: "invalid" });
    const checked = validateProductSearch(given);
    if ("errors" in checked) return { ok: false, code: "invalid", errors: checked.errors } as const;
    const { search, status } = checked.filter;
    values = [null, search ?? null, status ?? null, firstDay(checked.period, now)];
  }

  return call(actor.query, "SELECT souqak.export_vendor_products($1::bigint[],$2,$3,$4::date) AS answer",
    values, ({ items }) => items as ExportRow[]);
}

function csvName(value: string) {
  // Quoting alone does not stop spreadsheets from interpreting a cell as a formula.
  const safe = /^[\t\r\n]|^[\s\p{Cf}]*[=+@\-＝＋＠－]/u.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

function csv(items: ExportRow[]) {
  const lines = items.map(({ number, nameAr, nameEn, priceMinor, currency, status }) => {
    const minor = priceMinor.padStart(3, "0");
    const price = minor.slice(0, -2) + "." + minor.slice(-2);
    return [number, csvName(nameAr), csvName(nameEn), price, currency, status].join(",");
  });
  return ["\uFEFFnumber,name_ar,name_en,price,currency,status", ...lines, ""].join("\r\n");
}

export function createVendorProductExport(resolve: (headers: Headers, store: string) => Promise<Actor | null>,
  origin: string, now = Date.now) {
  return async (request: Request, store: string) => {
    const stopped = stop(request, origin, ["POST"]);
    if (stopped) return stopped;
    if (store.length > 80 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(store)) return reply(404, "missing");
    try {
      const input = await readJson(request, 8192);
      if (input instanceof Response) return input;
      const actor = await resolve(request.headers, store);
      if (!actor) return reply(401, "signed_out");
      if (actor.merchantId !== store) return reply(403, "denied");
      if (new URL(request.url).searchParams.size) return send(invalid({ search: "not_supported" }));
      const result = await exportProducts(actor, input, now());
      if (!result.ok) return send(result);
      return new Response(csv(result.value), { headers: {
        "Cache-Control": "no-store",
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="products.csv"',
        "X-Content-Type-Options": "nosniff",
      } });
    } catch (error) {
      return failed(error);
    }
  };
}
