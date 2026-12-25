// F001, the factory's home: the numbers it shows, where each one leads, and what can be done today. Used by the page and its parts.
import { readRequests, requestsAddress, type Group, type Row } from "./factory-requests.ts";
import type { NoticeList } from "./server/notifications.ts";
import type { FactoryFigures } from "./server/reports.ts";

/** The name of the page. Here and not beside the component: a page on the server gets only a reference out of a browser file. */
export const homeTitle = { ar: "الرئيسية", en: "Home" };
export const homeAddress = (store = "") => "/factory/home" + (store && "?" + new URLSearchParams({ store }));

/** The parts of the page need one of these. Either of them opens the page. */
export const homeRights = ["factory.request.read", "factory.report.read"] as const;
export const shownRequests = 7, shownProducts = 5, shownNotices = 4;

/** A part as the server answered it: `denied` is left out of the page, `failed` is said. */
export type Part<T> = { kind: "open"; value: T } | { kind: "denied" | "failed" };
/** One part that cannot be read leaves the others on the page. */
export async function part<T>(read: Promise<{ ok: true; value: unknown } | { ok: false; code: string }>): Promise<Part<T>> {
  try {
    const found = await read;
    if (found.ok) return { kind: "open", value: found.value as T };
    return { kind: found.code === "denied" ? "denied" : "failed" };
  } catch (error) {
    console.error("A part of the factory's home could not be read:", (error as { code?: unknown } | null)?.code ?? "without a code");
    return { kind: "failed" };
  }
}

/** The list of F002. `total` follows what was asked for, `counts` are of everything this factory ever got. */
export type Requests = { total: number; items: Row[]; counts: Record<"new" | "ready" | "progress" | "completed" | "cancelled", number> };
/** `fresh`: the new requests. `making`: those in production, only their number is shown. `asked`: what was asked for most in 30 days. */
export type Home = { fresh: Part<Requests>; making: Part<Requests>; asked: Part<FactoryFigures>; notices: Part<NoticeList> };

type Words = readonly [ar: string, en: string];
/** F002 with one state chosen, or with everything. */
export const requestsIn = (store: string, stage: Group | "" = "") => requestsAddress(store, readRequests(new URLSearchParams()), { stage });
export const everything = ({ counts }: Requests) => counts.new + counts.progress + counts.completed + counts.cancelled;

export type Figure = { key: "all" | "completed" | "new" | "production"; words: Words; count: number; href: string };
/** Five are drawn. The fifth, the revenue, is recorded nowhere. */
export function figuresOf(store: string, { fresh, making }: Pick<Home, "fresh" | "making">): Figure[] {
  const found: Figure[] = [];
  if (fresh.kind === "open") {
    const { counts } = fresh.value;
    found.push({ key: "all", words: ["إجمالي الطلبات", "Total requests"], count: everything(fresh.value), href: requestsIn(store) },
      { key: "completed", words: ["طلبات مكتملة", "Completed requests"], count: counts.completed, href: requestsIn(store, "completed") },
      { key: "new", words: ["طلبات جديدة", "New requests"], count: counts.new, href: requestsIn(store, "new") });
  }
  if (making.kind === "open")
    found.push({ key: "production", words: ["طلبات قيد التصنيع", "In production"], count: making.value.total, href: requestsIn(store, "production") });
  return found;
}

/** Without an address it cannot be done now, and `more` says why. */
export type Action = { key: "requests" | "quote"; words: Words; more: Words; count?: number; href: string | null };
/** Four are drawn. A factory cannot start a request, and there is no page of reports. A quote is written on the page of its request. */
export function actionsOf(store: string, permissions: readonly string[], { fresh }: Pick<Home, "fresh">): Action[] {
  if (fresh.kind !== "open") return [];
  const { ready } = fresh.value.counts, quote = { key: "quote", words: ["إنشاء عرض سعر", "Create a quote"] } as const;
  const actions: Action[] = [{ key: "requests", words: ["طلبات التصنيع", "Manufacturing requests"],
    more: ["كل ما طلبه التجار من مصنعك", "Everything traders asked your factory for"], href: requestsIn(store) }];
  if (permissions.includes("factory.request.quote")) actions.push(ready
    ? { ...quote, more: ["طلبات جاهزة للتسعير:", "Ready to price:"], count: ready, href: requestsIn(store, "ready") }
    : { ...quote, more: ["لا يوجد طلب جاهز للتسعير الآن", "No request is ready to price now"], href: null });
  return actions;
}
