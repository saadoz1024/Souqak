// What the two addresses of the customers draw: the list (V013), and the list with one customer beside it (V014, V015).
import type { Metadata } from "next";
import { Customers, CustomersNotice } from "../../../../components/store/customers";
import { listAddress, path, readAddress, refusal, refusalWords } from "../../../../lib/customers";
import { listCustomers, readCustomer } from "../../../../lib/server/customers";
import { locale, openVendorPage } from "../open-page";

const title = { ar: "العملاء", en: "Customers" };
export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

export type Query = Promise<Record<string, string | string[] | undefined>>;
/** `wanted`: the customer in the path, null on the list's own address. */
export async function openCustomers(searchParams: Query, wanted: string | null = null) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(name, value);
  const asked = params.get("store") ?? "", address = readAddress(params, wanted ?? "");
  const own = path + (address.customer && "/" + address.customer);
  const opened = await openVendorPage({ current: "customers", title, path: own, here: asked ? listAddress(asked, address, { page: address.page }) : own, asked });
  if (!("frame" in opened)) return opened.page;
  const { lang, member, business, frame } = opened, { search, city, state, page, size } = address;
  const [list, found] = await Promise.all([listCustomers(member, { search, city, state, page, size }),
    address.customer ? readCustomer(member, address.customer, { page: "1", size: "10" }) : null]);
  if (!list.ok) {
    const why = refusal(list.code);
    return frame(<CustomersNotice lang={lang} words={refusalWords(why, lang)} again={why === "failed" || why === "unconfirmed"} />);
  }
  const may = (right: string) => business.permissions.includes(right);
  return frame(<Customers lang={lang} owner={member.accountId} store={business.id} storeName={business.name} address={address} list={list.value}
    customer={found?.ok ? found.value : null} problem={wanted === null || found?.ok ? null : found ? refusal(found.code) : "missing"}
    rights={{ block: may("vendor.customer.block"), export: may("vendor.customer.export") }} />);
}
