import { cookies, headers } from "next/headers";
import { catalogSnapshot } from "../../lib/dashboard-server";
import { priceRange } from "../../lib/filters";
import { Storefront } from "../../components/storefront";

export const dynamic = "force-dynamic";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const locale =
    (await cookies()).get("souqak-lang")?.value === "en" ? "en" : "ar";
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(await searchParams)) {
    if (value !== undefined)
      params.set(name, Array.isArray(value) ? value[0] : value);
  }
  const snapshot = catalogSnapshot(await headers());
  const { items } = snapshot.query(new URLSearchParams());
  const selection =
    params.size && !params.has("product") && !priceRange(params).invalid
      ? snapshot.query(params)
      : undefined;
  return (
    <Storefront
      revision={snapshot.revision}
      expires={snapshot.expires}
      initialLocale={locale}
      products={items}
      initialList={selection?.items}
    />
  );
}
