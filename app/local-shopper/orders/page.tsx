import { ShopperRead } from "../../../components/local-shopper/orders/shopper-read";

export default async function Page({ searchParams }: {
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  const { lang } = await searchParams;
  return <ShopperRead kind="orders" language={lang === "en" ? "en" : "ar"} />;
}
