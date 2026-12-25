import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SupplierChoice, SupplierFrame, SupplierNotice } from "../../../../components/store/supplier-frame";
import { WalletPage } from "../../../../components/store/wallet";
import { listTransactions, readOverview, readWallet } from "../../../../lib/server/ledger";
import { openSupplier, supplierHeader } from "../../../../lib/server/supplier-page";
import { historyQuestion, readWalletAddress, walletAddress, type History, type Overview, type Wallet } from "../../../../lib/wallet";

export const dynamic = "force-dynamic";
const title = { ar: "المحفظة", en: "Wallet" };
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  const lang = await locale();
  return { title: (lang === "en" ? "Souqak | " : "سوقك | ") + title[lang] };
}

/** S012, with S013 as a window on it. The store and what is chosen stand in the address. */
export default async function SupplierWalletPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) if (typeof value === "string") params.set(name, value);
  const asked = params.get("store") ?? "", address = readWalletAddress(params), lang = await locale(), sent = await headers();
  const to = (store: string) => walletAddress("supplier", store, address, { page: address.page }), here = to(asked);
  const door = await openSupplier(sent, asked, "supplier.money.read");
  if (door.kind === "signed_out") {
    const ended = (await cookies()).getAll().some(({ name }) => name.includes("souqak-session"));
    redirect("/sign-in?next=" + encodeURIComponent(here) + (ended ? "&ended=1" : ""));
  }
  if (door.kind === "open" && !asked) redirect(to(door.business.id));
  const header = await supplierHeader(sent, door.kind, here);
  const frame = (content: React.ReactNode) => <SupplierFrame lang={lang} current="wallet" header={header} store={asked}>{content}</SupplierFrame>;
  if (door.kind === "choose") return frame(<SupplierChoice lang={lang} title={title} href="/supplier/wallet" stores={door.stores} />);
  if (door.kind !== "open") return frame(<SupplierNotice lang={lang} kind={door.kind} title={title} />);

  const { member, business } = door;
  const [overview, wallet, first] = await Promise.all([readOverview(member, { period: address.period }), readWallet(member), listTransactions(member, historyQuestion(address))]);
  let history = first;
  // Nothing is left of the last page: show the one before.
  if (history.ok) {
    const { page, size, total } = history.value as History, pages = Math.max(1, Math.ceil(total / size));
    if (page > pages) history = await listTransactions(member, historyQuestion({ ...address, page: String(pages) }));
  }
  if (!overview.ok || !wallet.ok || !history.ok)
    return frame(<SupplierNotice lang={lang} kind={[overview, wallet, history].some(read => !read.ok && read.code === "denied") ? "denied" : "failed"} title={title} />);
  return frame(<WalletPage lang={lang} kind="supplier" account={member.accountId} store={business.id} address={address} now={Date.now()}
    overview={overview.value as unknown as Overview} history={history.value as History} wallet={wallet.value as Wallet} />);
}
