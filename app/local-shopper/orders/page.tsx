import { ShopperRead } from "../../../components/local-shopper/orders/shopper-read";
import { requireLocalShopperPage } from "../../../lib/server/local-shopper-page";

export default async function Page({ searchParams }: {
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  await requireLocalShopperPage();
  const { lang } = await searchParams;
  return <ShopperRead kind="orders" language={lang === "en" ? "en" : "ar"} />;
}
