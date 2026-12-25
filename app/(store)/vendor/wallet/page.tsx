import type { Metadata } from "next";
import { StaffNotice } from "../../../../components/store/staff";
import { WalletPage } from "../../../../components/store/wallet";
import { listTransactions, readOverview, readWallet } from "../../../../lib/server/ledger";
import { historyQuestion, readWalletAddress, walletAddress, type History, type Overview, type Wallet } from "../../../../lib/wallet";
import { locale, openVendorPage } from "../open-page";

export const dynamic = "force-dynamic";
const title = { ar: "المحفظة", en: "Wallet" };

export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

/** V018 and V020, with V019 as a window on it. The store and what is chosen stand in the address. */
export default async function VendorWalletPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(name, value);
  const asked = params.get("store") ?? "", address = readWalletAddress(params);
  const open = await openVendorPage({ current: "wallet", title, path: "/vendor/wallet", asked, here: walletAddress("vendor", asked, address, { page: address.page }) });
  if ("page" in open) return open.page;
  const { lang, member, business, frame } = open;

  const [overview, wallet, first] = await Promise.all([readOverview(member, { period: address.period }), readWallet(member), listTransactions(member, historyQuestion(address))]);
  let history = first;
  // Nothing is left of the last page: show the one before.
  if (history.ok) {
    const { page, size, total } = history.value as History, pages = Math.max(1, Math.ceil(total / size));
    if (page > pages) history = await listTransactions(member, historyQuestion({ ...address, page: String(pages) }));
  }
  if (!overview.ok || !wallet.ok || !history.ok)
    return frame(<StaffNotice lang={lang} kind={[overview, wallet, history].some(read => !read.ok && read.code === "denied") ? "denied" : "failed"} title={title} />);
  return frame(<WalletPage lang={lang} kind="vendor" account={member.accountId} store={business.id} address={address} now={Date.now()}
    overview={overview.value as unknown as Overview} history={history.value as History} wallet={wallet.value as Wallet} />);
}
