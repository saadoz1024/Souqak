import { generateMetadata, openCustomers, type Query } from "../open";

export const dynamic = "force-dynamic";
export { generateMetadata };

/** V014 and V015: one customer, beside the list. */
export default async function CustomerPage({ params, searchParams }: { params: Promise<{ customer: string }>; searchParams: Query }) {
  return openCustomers(searchParams, (await params).customer);
}
