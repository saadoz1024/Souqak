import { generateMetadata, openCustomers, type Query } from "./open";

export const dynamic = "force-dynamic";
export { generateMetadata };

/** V013: the customers of a store. */
export default function CustomersPage({ searchParams }: { searchParams: Query }) {
  return openCustomers(searchParams);
}
