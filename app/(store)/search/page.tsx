import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { publicSnapshot } from "../../../lib/dashboard-server";
import { visibleLabels } from "../../../lib/labels";
import { shownPicture } from "../../../lib/product-picture";
import { searchResults } from "../../../lib/search-results";
import { shopVisitor } from "../../../lib/visitor";
import { Search } from "../../../components/store/search";

export const dynamic = "force-dynamic";

const locale = async () => (await cookies()).get("souqak-lang")?.value === "en" ? "en" as const : "ar" as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: await locale() === "en" ? "Souqak | Search results" : "سوقك | نتائج البحث" };
}

export default async function SearchPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const lang = await locale();
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams))
    for (const one of value === undefined ? [] : [value].flat()) params.append(name, one);

  // A failed search must not look like an empty one.
  const asked = await headers();
  const [snapshot, { visitor, person, basket }] = await Promise.all([publicSnapshot(asked).catch(() => null), shopVisitor(asked)]);
  if (!snapshot) {
    return (
      <main style={{ padding: 48 }}>
        <p role="alert">{lang === "ar" ? "تعذّر تحميل المنتجات الآن." : "Products are temporarily unavailable."}</p>
        <a href="">{lang === "ar" ? "حاول مرة أخرى" : "Try again"}</a>
      </main>
    );
  }
  const { items } = snapshot.query(new URLSearchParams());
  const results = searchResults(items, params);
  return <Search lang={lang} query={params.toString()} results={results}
    pictures={Object.fromEntries(results.items.map(({ slug, image }) => [slug, shownPicture(image)]))}
    products={items} categories={visibleLabels(items).categories} visitor={visitor} owner={person?.accountId ?? null} first={basket} />;
}
