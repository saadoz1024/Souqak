// What the vendor's pages do before they show anything: the frame, the session and the choice of the store.
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Dashboard, type HeaderData } from "../../../components/store/dashboard";
import { StoreChoice } from "../../../components/store/products";
import { StaffNotice } from "../../../components/store/staff";
import type { Locale } from "../../../lib/catalog";
import { publicSnapshot } from "../../../lib/dashboard-server";
import { visibleLabels } from "../../../lib/labels";
import { app, type Business, type Member } from "../../../lib/server/request";
import { shopVisitor } from "../../../lib/visitor";

export type Words = { ar: string; en: string };
export const locale = async (): Promise<Locale> => (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";

/** `ready`: whether the server part of this page exists here. `path`: the page without a store. `here`: with everything chosen. */
export async function openVendorPage({ current, title, path, here, asked, ready }: {
  current: string; title: Words; path: string; here: string; asked: string; ready: boolean;
}): Promise<{ page: React.ReactNode } | { page?: undefined; lang: Locale; member: Member; business: Business; frame: (content: React.ReactNode) => Promise<React.ReactNode> }> {
  const [lang, sent] = [await locale(), await headers()];
  // The search box and the basket in the header need the shop's public list. Without it the page still works.
  const shop = publicSnapshot(sent).then(snapshot => snapshot.query(new URLSearchParams()).items).catch(() => null);
  const frame = async (visitor: HeaderData["visitor"], content: React.ReactNode) => {
    const [products, { person, basket }] = await Promise.all([shop, visitor === "in" ? shopVisitor(sent) : { person: null, basket: null }]);
    return (
      <Dashboard lang={lang} current={current} phoneMenu
        header={{ products, categories: visibleLabels(products ?? []).categories, visitor, owner: person?.accountId ?? null, first: basket, here }}>{content}</Dashboard>
    );
  };
  const notice = async (visitor: HeaderData["visitor"], kind: "closed" | "denied" | "failed") => ({ page: await frame(visitor, <StaffNotice lang={lang} kind={kind} title={title} />) });

  let running, businesses;
  try {
    running = await app();
    businesses = await running?.who.businesses(sent);
  } catch {
    return notice("out", "failed");
  }
  if (!running) return notice("closed", "closed");
  if (!businesses) {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  if (!ready) return notice("in", "closed");
  // A person of a supplier or a factory has no vendor pages.
  const mine = businesses.filter(({ permissions }) => permissions.some(name => name.startsWith("vendor.")));
  if (!asked && mine.length === 1) redirect(path + "?store=" + mine[0]!.id);
  if (!asked && mine.length) return { page: await frame("in", <StoreChoice lang={lang} title={title} path={path} stores={mine.map(({ id, name }) => ({ id, name }))} />) };
  const business = mine.find(({ id }) => id === asked);
  if (!business) return notice("in", "denied");
  const member = await running.who.member(sent, business.id).catch(() => null);
  return member ? { lang, member, business, frame: content => frame("in", content) } : notice("in", "failed");
}
