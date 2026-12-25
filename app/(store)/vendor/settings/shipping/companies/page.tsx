import { ShippingCompanies } from "../../../../../../components/store/shipping-companies";
import type { Carrier } from "../../../../../../lib/shipping";
import { shippingFrame, shippingMetadata, type Search } from "../frame";

export const dynamic = "force-dynamic";
export const generateMetadata = () => shippingMetadata("companies");

/** V037 to V042: the shipping companies of a store. */
export default function ShippingCompaniesPage({ searchParams }: { searchParams: Search }) {
  return shippingFrame("companies", searchParams, ["carrier"], (open, companies) => <ShippingCompanies {...open} companies={companies as Carrier[]} />);
}
