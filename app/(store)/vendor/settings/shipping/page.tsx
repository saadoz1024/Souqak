import { Shipping } from "../../../../../components/store/shipping";
import type { Carrier, Rules, Zone } from "../../../../../lib/shipping";
import { shippingFrame, shippingMetadata, type Search } from "./frame";

export const dynamic = "force-dynamic";
export const generateMetadata = () => shippingMetadata("settings");

/** V043: the conditions, the days and the zones of a store. */
export default function ShippingSettingsPage({ searchParams }: { searchParams: Search }) {
  return shippingFrame("settings", searchParams, ["shipping", "zone", "carrier"], (open, [rules], zones, companies) =>
    <Shipping {...open} rules={(rules ?? null) as Rules | null} zones={zones as Zone[]} companies={companies as Carrier[]} />);
}
