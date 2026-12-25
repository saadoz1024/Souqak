import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Dashboard, type HeaderData } from "../../../../../components/store/dashboard";
import { ShippingNotice, ShippingStores, shippingTitles, type ShippingPage } from "../../../../../components/store/shipping-frame";
import type { Locale } from "../../../../../lib/catalog";
import { publicSnapshot } from "../../../../../lib/dashboard-server";
import { visibleLabels } from "../../../../../lib/labels";
import { app } from "../../../../../lib/server/request";
import { readSettings, type Kind } from "../../../../../lib/server/store-settings";
import { companiesPage, shippingPage } from "../../../../../lib/shipping";
import { shopVisitor } from "../../../../../lib/visitor";

const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function shippingMetadata(page: ShippingPage): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + shippingTitles[page][lang] };
}

export type Search = Promise<Record<string, string | string[] | undefined>>;
/** `write`: this person may change the shipping, and not only look at it. */
export type Open = { lang: Locale; account: string; store: string; write: boolean };

/** One of the two shipping pages inside the dashboard. The store stands in the address, so that a person with two stores can keep both open. */
export async function shippingFrame(page: ShippingPage, search: Search, kinds: Kind[], show: (open: Open, ...rows: Record<string, unknown>[][]) => React.ReactNode) {
  const { store } = await search, asked = typeof store === "string" ? store : "";
  const address = page === "settings" ? shippingPage : companiesPage, here = address(encodeURIComponent(asked));
  const [lang, sent] = [await locale(), await headers()];

  // The search box and the basket in the header need the shop's public list. Without it the page still works.
  const shop = publicSnapshot(sent).then(snapshot => snapshot.query(new URLSearchParams()).items).catch(() => null);
  const frame = async (visitor: HeaderData["visitor"], content: React.ReactNode) => {
    const [products, { person, basket }] = await Promise.all([shop, visitor === "in" ? shopVisitor(sent) : { person: null, basket: null }]);
    return (
      <Dashboard lang={lang} current="settings" phoneMenu
        header={{ products, categories: visibleLabels(products ?? []).categories, visitor, owner: person?.accountId ?? null, first: basket, here }}>{content}</Dashboard>
    );
  };
  const notice = (kind: "closed" | "denied" | "failed") => <ShippingNotice lang={lang} page={page} kind={kind} />;

  let running, businesses;
  try {
    running = await app();
    businesses = await running?.who.businesses(sent);
  } catch {
    return frame("out", notice("failed"));
  }
  if (!running) return frame("closed", notice("closed"));
  if (!businesses) {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }

  const mine = businesses.filter(({ permissions }) => permissions.includes("vendor.store.read"));
  if (!asked && mine.length === 1) redirect(address(mine[0]!.id));
  if (!asked && mine.length) return frame("in", <ShippingStores lang={lang} page={page} stores={mine.map(({ id, name }) => ({ id, name }))} />);
  const business = mine.find(({ id }) => id === asked);
  if (!business) return frame("in", notice("denied"));

  const actor = await running.who.member(sent, business.id).catch(() => null);
  const read = actor && await Promise.all(kinds.map(kind => readSettings(actor, kind)));
  if (!read) return frame("in", notice("failed"));
  const rows = [];
  for (const found of read) {
    if (!found.ok) return frame("in", notice(found.code === "denied" ? "denied" : "failed"));
    rows.push(found.value.rows);
  }
  return frame("in", show({ lang, account: actor.accountId, store: business.id, write: business.permissions.includes("vendor.shipping.write") }, ...rows));
}
