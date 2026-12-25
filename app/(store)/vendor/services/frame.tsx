import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Dashboard, type HeaderData } from "../../../../components/store/dashboard";
import { ServicesNotice, ServicesStores, type NoticeKind } from "../../../../components/store/services";
import type { Locale, Text } from "../../../../lib/catalog";
import { publicSnapshot } from "../../../../lib/dashboard-server";
import { visibleLabels } from "../../../../lib/labels";
import { app, type Member } from "../../../../lib/server/request";
import { shopVisitor } from "../../../../lib/visitor";

const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function servicesMetadata(title: Text): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

export type Search = Promise<Record<string, string | string[] | undefined>>;
export type Open = { lang: Locale; account: string; store: string; member: Member; asked: Awaited<Search>; can(permission: string): boolean };
/** `here`: the address of the page for a store. */
export type Page = { title: Text; here(store: string): string };

/** One of the pages under Services inside the dashboard. `show` answers with the page, or names why there is none. The store
 * stands in the address, so that a person with two stores can keep both open. */
export async function servicesFrame({ title, here }: Page, search: Search, show: (open: Open) => Promise<NoticeKind | React.ReactElement>) {
  const asked = await search, wanted = typeof asked.store === "string" ? asked.store : "";
  const [lang, sent] = [await locale(), await headers()];

  // The search box and the basket in the header need the shop's public list. Without it the page still works.
  const shop = publicSnapshot(sent).then(snapshot => snapshot.query(new URLSearchParams()).items).catch(() => null);
  const frame = async (visitor: HeaderData["visitor"], content: React.ReactNode) => {
    const [products, { person, basket }] = await Promise.all([shop, visitor === "in" ? shopVisitor(sent) : { person: null, basket: null }]);
    return (
      <Dashboard lang={lang} current="services" phoneMenu
        header={{ products, categories: visibleLabels(products ?? []).categories, visitor, owner: person?.accountId ?? null, first: basket, here: here(wanted) }}>{content}</Dashboard>
    );
  };
  const notice = (kind: NoticeKind, store = "") => <ServicesNotice lang={lang} title={title} kind={kind} store={store} />;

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
    redirect("/sign-in?next=" + encodeURIComponent(here(wanted)) + (ended ? "&ended=1" : ""));
  }

  const mine = businesses.filter(({ permissions }) => permissions.includes("vendor.store.read"));
  if (!wanted && mine.length === 1) redirect(here(mine[0]!.id));
  if (!wanted && mine.length) return frame("in", <ServicesStores lang={lang} title={title} stores={mine.map(({ id, name }) => ({ id, name, href: here(id) }))} />);
  const business = mine.find(({ id }) => id === wanted);
  if (!business) return frame("in", notice("denied"));
  const member = await running.who.member(sent, business.id).catch(() => null);
  if (!member) return frame("in", notice("failed"));
  const shown = await show({ lang, account: member.accountId, store: business.id, member, asked, can: permission => business.permissions.includes(permission) });
  return frame("in", typeof shown === "string" ? notice(shown, business.id) : shown);
}

/** What the page says for an answer of the server that is no page. */
export const reason = (code: string): NoticeKind =>
  code === "denied" || code === "missing" ? code : code.endsWith("_closed") ? "off" : "failed";
