import { cookies, headers } from "next/headers";
import { PolicyPage } from "../../components/store/policy-page";
import { shopPage } from "../../lib/shop-page";
import { storefrontPages, type StorefrontPage } from "../../lib/storefront-pages";

const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

/** What the four information pages do alike. Their files only say which of them they are. */
export async function openPolicy(page: StorefrontPage) {
  const lang = await locale();
  const { header, help } = await shopPage(await headers(), `/${page}`);
  return <PolicyPage lang={lang} page={page} header={header} contacts={help?.contacts ?? []} />;
}

export async function policyMetadata(page: StorefrontPage) {
  const lang = await locale();
  return { title: `${lang === "en" ? "Souqak" : "سوقك"} | ${storefrontPages[page][lang]}` };
}
