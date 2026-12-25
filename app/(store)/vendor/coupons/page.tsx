import type { Metadata } from "next";
import { Coupons } from "../../../../components/store/coupons";
import { StaffNotice } from "../../../../components/store/staff";
import { listCoupons, listCouponUses } from "../../../../lib/server/coupons";
import { statuses } from "../../../../lib/coupons";
import { locale, openVendorPage } from "../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "الكوبونات", en: "Coupons" }, path = "/vendor/coupons";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Coupons" : "سوقك | الكوبونات" };
}

/** A store's coupons, or with `?view=uses` the orders that used one. */
export default async function CouponsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams, one = (name: string) => typeof query[name] === "string" ? query[name].trim() : "";
  const asked = one("store"), view = one("view") === "uses" ? "uses" : "coupons", search = one("search").slice(0, 100), status = view === "coupons" ? statuses.find(name => name === one("status")) ?? "" : "";
  const page = /^[1-9]\d{0,5}$/.test(one("page")) ? Number(one("page")) : 1;
  const chosen = Object.entries({ store: asked, view: view === "uses" ? view : "", search, status, page: page > 1 ? String(page) : "" }).filter(([, value]) => value);
  const opened = await openVendorPage({ current: "coupons", title, path, here: path + (chosen.length ? "?" + new URLSearchParams(chosen) : ""), asked });
  if (!("frame" in opened)) return opened.page;
  const { lang, member, business, frame } = opened, input = { ...(search && { search }), page: String(page) };
  const may = { write: business.permissions.includes("vendor.coupon.write"), publish: business.permissions.includes("vendor.coupon.publish") };
  const notice = (code: string) => frame(<StaffNotice lang={lang} kind={code === "denied" ? "denied" : "failed"} title={title} />);
  // The coupon's days are days in Riyadh.
  const who = { lang, account: member.accountId, store: business.id, may, today: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date()) };
  if (view === "uses") {
    const uses = await listCouponUses(member, input);
    return uses.ok ? frame(<Coupons {...who} shown={{ view, search, status, page: uses.value.page, size: uses.value.size, total: uses.value.total, rows: uses.value.uses }} />) : notice(uses.code);
  }
  const list = await listCoupons(member, { ...input, ...(status && { status }) });
  return list.ok ? frame(<Coupons {...who} shown={{ view, search, status, page: list.value.page, size: list.value.size, total: list.value.total, rows: list.value.coupons }} />) : notice(list.code);
}
