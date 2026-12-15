import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { appearances, includes } from "../../../../lib/appearance";
import { readPublishedAppearance } from "../../../../lib/server/appearance";
import { PublishedAppearance } from "../../../../components/dashboards/appearance-view";

type Props = {
  params: Promise<{ store: string }>;
  searchParams: Promise<{ lang?: string }>;
};

export default async function StorePage({ params, searchParams }: Props) {
  const { store } = await params;
  if (!includes(appearances, store)) notFound();
  const published = readPublishedAppearance(await headers(), store);
  if (!published) notFound();
  return (
    <PublishedAppearance
      {...published}
      lang={(await searchParams).lang === "en" ? "en" : "ar"}
    />
  );
}
