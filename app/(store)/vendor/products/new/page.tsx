import type { Metadata } from "next";
import ProductPage, { generateMetadata as metadata } from "../[product]/page";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const params = async () => ({ product: "new" });

export const generateMetadata = ({ searchParams }: Props): Promise<Metadata> => metadata({ params: params(), searchParams });

/** V057: the same form with nothing in it yet. */
export default function NewProductPage({ searchParams }: Props) {
  return <ProductPage params={params()} searchParams={searchParams} />;
}
