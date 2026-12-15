import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { appearances, includes } from "../../../../lib/appearance";
import { localAppearanceEnabled } from "../../../../lib/dashboard-server";
import { readAppearance } from "../../../../lib/server/appearance";
import {
  AppearanceEditor,
  AppearanceDenied,
} from "../../../../components/dashboards/appearance-editor";

export const dynamic = "force-dynamic";

type Query = Promise<{ store?: string; lang?: string }>;

export default async function AppearancePage({
  searchParams,
}: {
  searchParams: Query;
}) {
  if (!localAppearanceEnabled()) notFound();
  const { lang, store = "living" } = await searchParams;
  if (!includes(appearances, store)) notFound();
  const locale =
    lang === "en" ||
    (lang !== "ar" && (await cookies()).get("souqak-lang")?.value === "en")
      ? "en"
      : "ar";
  const initial = readAppearance(await headers(), store);
  return initial ? (
    <AppearanceEditor key={store} initial={initial} initialLang={locale} />
  ) : (
    <AppearanceDenied lang={locale} store={store} />
  );
}
