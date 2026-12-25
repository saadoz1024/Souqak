import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { DeliveryAddress } from "../../../../components/store/register";
import { listAddresses, shortAddressRequired } from "../../../../lib/server/addresses";
import { app } from "../../../../lib/server/request";

export const dynamic = "force-dynamic";
const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Delivery address" : "سوقك | عنوان التوصيل" };
}

/** W019. */
export default async function AddressPage() {
  const running = await app().catch(() => null);
  const person = await running?.who.person(await headers()).catch(() => null);
  if (!person) redirect("/sign-in?next=/register/address");
  // When the book cannot be read, the form is still right: the server makes the first address the default one anyway.
  const book = await listAddresses(person).catch(() => null);
  return <DeliveryAddress lang={await locale()} owner={person.accountId} first={book?.ok === true && !book.value.addresses.length} shortAddress={shortAddressRequired() ? "required" : "optional"} />;
}
