import type { Metadata } from "next";
import { MyAddresses } from "../../../../components/store/my-addresses";
import { openAccount, pageLanguage } from "../../../../lib/account-page";
import { listAddresses, shortAddressRequired } from "../../../../lib/server/addresses";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: await pageLanguage() === "en" ? "Souqak | My address" : "سوقك | عنواني" };
}

/** W050. */
export default async function MyAddressesPage() {
  const { page, person } = await openAccount("/account/addresses");
  const read = person && await listAddresses(person).catch(() => null);
  return <MyAddresses {...page} shortAddress={shortAddressRequired() ? "required" : "optional"} book={read?.ok ? read.value.addresses : null} />;
}
