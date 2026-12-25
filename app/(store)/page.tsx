import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { StoreFooter } from "../../components/store/footer";
import { Home } from "../../components/store/home";
import { firstProducts, oldHomeLink } from "../../lib/home";
import { shownPicture } from "../../lib/product-picture";
import { publishedHome, shopPage } from "../../lib/shop-page";

export const dynamic = "force-dynamic";

const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak" : "سوقك" };
}

export default async function HomePage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams))
    for (const one of value === undefined ? [] : [value].flat()) params.append(name, one);
  const moved = oldHomeLink(params);
  if (moved) redirect(moved);

  const lang = await locale();
  const [{ header, help }, slots] = await Promise.all([shopPage(await headers(), "/"), publishedHome()]);
  const { products, categories, visitor, owner, first } = header;
  // A list that could not be read must not look like a shop without products.
  if (!products) {
    return (
      <main style={{ padding: 48 }}>
        <p role="alert">{lang === "ar" ? "تعذّر تحميل الصفحة الآن." : "The page cannot be loaded right now."}</p>
        <a href="">{lang === "ar" ? "حاول مرة أخرى" : "Try again"}</a>
      </main>
    );
  }
  const shown = [...products.slice(0, firstProducts), ...Object.values(slots).flatMap(items => items.flatMap(item => item.products))];
  return (
    <>
      <Home lang={lang} slots={slots} products={products} categories={categories} visitor={visitor} owner={owner} first={first}
        pictures={Object.fromEntries(shown.map(({ slug, image }) => [slug, shownPicture(image)]))} now={Date.now()} />
      <StoreFooter lang={lang} contacts={help?.contacts ?? []} />
    </>
  );
}
