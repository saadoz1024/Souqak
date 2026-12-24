import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { VendorHome } from "../../../../components/store/vendor-home";
import { shownPicture } from "../../../../lib/product-picture";
import { isOpen } from "../../../../lib/server/access-switches";
import { app } from "../../../../lib/server/request";
import { readHome } from "../../../../lib/vendor-home";
import { locale, openVendorPage, waitingPage } from "../open-store-page";

export const dynamic = "force-dynamic";
const title = { ar: "الرئيسية", en: "Home" };

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | " + title.en : "سوقك | " + title.ar };
}

type Search = Promise<Record<string, string | string[] | undefined>>;

/** V010 and V053, one page. The store stands in the address. */
export default async function HomePage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={waitingPage(await locale(), "home", title, "/vendor/home")}>
      <Content searchParams={searchParams} />
    </Suspense>
  );
}

/** Signed in, and a member of no store. Such a person has an application or nothing yet, and /vendor/start knows both. */
async function withoutStore(): Promise<boolean> {
  const businesses = await app().then(async running => running?.who.businesses(await headers())).catch(() => null);
  return !!businesses && !businesses.some(({ permissions }) => permissions.some(name => name.startsWith("vendor.")));
}

async function Content({ searchParams }: { searchParams: Search }) {
  const { store } = await searchParams, asked = typeof store === "string" ? store : "";
  if (!asked && await withoutStore()) redirect("/vendor/start");
  const open = await openVendorPage({ current: "home", title, path: "/vendor/home", asked,
    here: "/vendor/home" + (asked ? "?store=" + encodeURIComponent(asked) : "") });
  if ("page" in open) return open.page;

  const { lang, member, business, frame } = open, home = await readHome(member);
  return frame(<VendorHome lang={lang} store={business.id} name={business.name} active={business.active} rights={business.permissions} home={home} now={Date.now()}
    visit={isOpen("stores") && home.opening.value?.open ? "/stores/" + business.id : null}
    art={{ setup: shownPicture("/design/vendor-start/setup.webp"), transfer: shownPicture("/design/vendor-home/transfer.webp"), balance: shownPicture("/design/vendor-home/balance.webp") }} />);
}
