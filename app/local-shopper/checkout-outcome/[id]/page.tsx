import { ShopperRead } from "../../../../components/local-shopper/orders/shopper-read";
import { requireLocalShopperPage } from "../../../../lib/server/local-shopper-page";

export default async function Page({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  await requireLocalShopperPage();
  const { lang } = await searchParams;
  const { id } = await params;
  return <ShopperRead key={id} id={id} kind="checkout" language={lang === "en" ? "en" : "ar"} />;
}
