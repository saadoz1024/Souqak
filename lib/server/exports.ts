// Lists to take out, as CSV: the same rows and columns as on the screen, nothing more. Server only.
// The database writes who took how many rows, never what was in them.
import { inLanguage } from "../catalog.ts";
import { closed } from "./access-switches.ts";
import { readFilter } from "./customers.ts";
import { call, createRoute, invalid, refuse, unexpected, type FieldError, type Result,
  type Route } from "./own-records.ts";
import { may, type Actor } from "./reports.ts";

type Resolve = (headers: Headers) => Actor | null | Promise<Actor | null>;

export type Export = {
  filename: string;
  /** UTF-8 text with the mark that Excel needs for Arabic. The page saves it as it is. */
  csv: string;
  rows: number;
  /** True when there were more rows than one export holds. Then the oldest are left out. */
  limited: boolean;
};

type Language = "ar" | "en";
type Text = { ar: string; en: string };
type Column<Row> = { title: Text; value: (row: Row, language: Language) => string | number | null };
type Taken<Row> = { rows: Row[]; limited: boolean };

/** A spreadsheet runs a cell that begins like a formula. A quote mark in front makes it plain text. */
export function csvCell(value: string | number | null): string {
  let cell = value === null ? "" : String(value);
  if (/^[=+\-@\t\r＝＋－＠]/.test(cell)) cell = "'" + cell;
  return /[",\r\n]/.test(cell) || cell !== cell.trim() ? `"${cell.replaceAll('"', '""')}"` : cell;
}

export function toCsv<Row>(columns: Column<Row>[], rows: Row[], language: Language): string {
  const lines = [columns.map(column => column.title[language]),
    ...rows.map(row => columns.map(column => column.value(row, language)))];
  return "﻿" + lines.map(line => line.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

const riyals = (minor: number) => (minor / 100).toFixed(2);
/** The day in Riyadh. */
const day = (at: string) => new Date(Date.parse(at) + 3 * 3600_000).toISOString().slice(0, 10);

const words: Record<string, Text> = {
  active: { ar: "نشط", en: "Active" },
  inactive: { ar: "غير نشط", en: "Inactive" },
  new: { ar: "جديد", en: "New" },
  accepted: { ar: "قيد المعالجة", en: "Processing" },
  shipped: { ar: "قيد المعالجة", en: "Processing" },
  completed: { ar: "مكتمل", en: "Completed" },
  cancelled: { ar: "ملغي", en: "Cancelled" },
  pending: { ar: "قيد الانتظار", en: "Pending" },
  card: { ar: "بطاقة", en: "Card" },
  apple_pay: { ar: "Apple Pay", en: "Apple Pay" },
  google_pay: { ar: "Google Pay", en: "Google Pay" },
  paypal: { ar: "PayPal", en: "PayPal" },
};
const word = (value: string, language: Language) => words[value]?.[language] ?? value;

type Product = { nameAr: string; nameEn: string; quantity: number };
const products = (list: Product[], language: Language) =>
  list.map(p => `${inLanguage({ ar: p.nameAr, en: p.nameEn }, language)} x${p.quantity}`).join("; ");

type CustomerRow = { name: string; city: string | null; orders: number; spentMinor: number; lastOrderAt: string;
  state: string };
const customerColumns: Column<CustomerRow>[] = [
  { title: { ar: "العميل", en: "Customer" }, value: row => row.name },
  { title: { ar: "المدينة", en: "City" }, value: row => row.city },
  { title: { ar: "عدد الطلبات", en: "Number of orders" }, value: row => row.orders },
  { title: { ar: "إجمالي المشتريات (ر.س)", en: "Total spent (SAR)" }, value: row => riyals(row.spentMinor) },
  { title: { ar: "آخر طلب", en: "Last order" }, value: row => day(row.lastOrderAt) },
  { title: { ar: "الحالة", en: "Status" }, value: (row, language) => word(row.state, language) },
];

type OrderRow = { number: string; customer: string; priceMinor: number; discountCode: string | null;
  afterDiscountMinor: number; status: string; placedAt: string; paymentMethod: string; products: Product[] };
const orderColumns: Column<OrderRow>[] = [
  { title: { ar: "الطلب", en: "Order" }, value: row => row.number },
  { title: { ar: "العميل", en: "Customer" }, value: row => row.customer },
  { title: { ar: "السعر (ر.س)", en: "Price (SAR)" }, value: row => riyals(row.priceMinor) },
  { title: { ar: "رمز الخصم", en: "Discount code" }, value: row => row.discountCode },
  { title: { ar: "بعد الخصم (ر.س)", en: "After discount (SAR)" }, value: row => riyals(row.afterDiscountMinor) },
  { title: { ar: "الحالة", en: "Status" }, value: (row, language) => word(row.status, language) },
  { title: { ar: "تاريخ الطلب", en: "Order date" }, value: row => day(row.placedAt) },
  { title: { ar: "المنتجات", en: "Products" }, value: (row, language) => products(row.products, language) },
  { title: { ar: "طريقة الدفع", en: "Payment method" }, value: (row, language) => word(row.paymentMethod, language) },
];

type SupplierRow = { number: string; trader: Text; totalMinor: number; status: string; placedAt: string;
  products: Product[] };
const supplierColumns: Column<SupplierRow>[] = [
  { title: { ar: "الطلب", en: "Order" }, value: row => row.number },
  { title: { ar: "التاجر", en: "Trader" }, value: (row, language) => row.trader[language] },
  { title: { ar: "تاريخ الطلب", en: "Order date" }, value: row => day(row.placedAt) },
  { title: { ar: "المنتجات", en: "Products" }, value: (row, language) => products(row.products, language) },
  { title: { ar: "الإجمالي (ر.س)", en: "Total (SAR)" }, value: row => riyals(row.totalMinor) },
  { title: { ar: "الحالة", en: "Status" }, value: (row, language) => word(row.status, language) },
];

const orderStates = ["new", "accepted", "processing", "shipped", "completed", "cancelled"];
const isDay = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(value)) && new Date(value + "T00:00:00Z").toISOString().startsWith(value);

/** The choices of an order list: status, days in Riyadh and a search by order number or name. */
function readOrderFilter(input: Record<string, unknown>, states: (value: string) => boolean) {
  const filter: Record<string, string> = {};
  const errors: [string, FieldError][] = [];
  for (const name of ["status", "from", "to", "search"]) {
    const value = input[name];
    if (value === undefined || value === "") continue;
    const good = typeof value === "string" && value.length <= 100
      && (name === "status" ? states(value) : name === "search" ? !/[\p{Cc}\p{Cs}]/u.test(value) : isDay(value));
    if (good) filter[name] = value as string;
    else errors.push([name, "invalid"]);
  }
  return errors.length ? { errors: Object.fromEntries(errors) } : { filter };
}

type Kind<Row> = {
  /** The rows name customers, so the list stays closed until SOUQAK_CUSTOMER_LISTS is on. */
  people: boolean;
  right: string;
  name: string;
  statement: string;
  columns: Column<Row>[];
  fields: readonly string[];
  filter: (input: Record<string, unknown>) =>
    { filter: Record<string, string> } | { errors: Record<string, FieldError> };
};

async function take<Row>(kind: Kind<Row>, actor: Actor, input: Record<string, unknown>): Promise<Result<Export>> {
  const off = kind.people ? closed("customers") : null;
  if (off) return off;
  if (!may(actor, kind.right)) return refuse("denied");
  const errors: [string, FieldError][] = unexpected(input, ["language", ...kind.fields]);
  const language: Language = input.language === "en" ? "en" : "ar";
  if (input.language !== undefined && input.language !== "ar" && input.language !== "en")
    errors.push(["language", "invalid"]);
  const checked = kind.filter(input);
  if ("errors" in checked) errors.push(...Object.entries(checked.errors));
  if (errors.length || "errors" in checked) return invalid(Object.fromEntries(errors));
  const answer = await call(actor.query, kind.statement, [JSON.stringify(checked.filter)],
    found => found.export as Taken<Row>);
  if (!answer.ok) return answer;
  const { rows, limited } = answer.value;
  const today = day(new Date().toISOString());
  return { ok: true, value: { filename: `${kind.name}-${today}.csv`,
    csv: toCsv(kind.columns, rows, language), rows: rows.length, limited } };
}

const customers: Kind<CustomerRow> = {
  people: true, right: "vendor.customer.export", name: "customers", columns: customerColumns,
  statement: "SELECT souqak.export_customers($1::jsonb) AS answer",
  fields: ["search", "city", "state"], filter: readFilter,
};
const storeOrders: Kind<OrderRow> = {
  people: true, right: "vendor.order.export", name: "orders", columns: orderColumns,
  statement: "SELECT souqak.export_store_orders($1::jsonb) AS answer",
  fields: ["status", "from", "to", "search"],
  filter: input => readOrderFilter(input, value => orderStates.includes(value)),
};
const supplierOrders: Kind<SupplierRow> = {
  people: false, right: "supplier.order.export", name: "supplier-orders", columns: supplierColumns,
  statement: "SELECT souqak.export_supplier_orders($1::jsonb) AS answer",
  fields: ["status", "from", "to", "search"],
  filter: input => readOrderFilter(input, value => /^[a-z-]{1,30}$/.test(value)),
};

export const exportCustomers = (actor: Actor, input: Record<string, unknown>) => take(customers, actor, input);
export const exportStoreOrders = (actor: Actor, input: Record<string, unknown>) => take(storeOrders, actor, input);
export const exportSupplierOrders = (actor: Actor, input: Record<string, unknown>) =>
  take(supplierOrders, actor, input);

// A POST, so that it comes from our own pages only and no link can start it.
const route = (work: (actor: Actor, input: Record<string, unknown>) => Promise<Result<Export>>) =>
  (resolve: Resolve, origin: string): Route => createRoute(resolve, origin, { write: work });

export const createCustomerExport = route(exportCustomers);
export const createOrderExport = route(exportStoreOrders);
export const createSupplierExport = route(exportSupplierOrders);
