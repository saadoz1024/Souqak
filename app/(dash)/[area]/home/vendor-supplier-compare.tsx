import type { ReactNode } from "react";
import type { Locale } from "../../../../lib/catalog";
import type { SupplierProfile } from "../../../../lib/demo-contract";
import type { SupplierFilter } from "./vendor-suppliers-filter";

type Place = { lang: Locale; store: string; filter: SupplierFilter };

/** What the supplier page shows for the comparison. The page has already checked the rights and read the directory. */
export type SupplierComparison = {
  title: Record<Locale, string>;
  /** The whole page when the address has `compare`. `asked` is every value as it came, so it can be unknown, repeated or
   * malformed. `suppliers` is everything this person may see. supplierAddress() makes the way back to the list. */
  View: (props: Place & { asked: readonly string[]; suppliers: readonly SupplierProfile[] }) => ReactNode;
  /** Between the filter and the list, for the form that opens the comparison. */
  Bar: (props: Place) => ReactNode;
  /** In the card of one supplier, to choose it. */
  Choice: (props: { lang: Locale; supplier: SupplierProfile }) => ReactNode;
};

/** Not built yet (VEN-028). Until it is, an address with `compare` shows the list. */
export const supplierComparison: SupplierComparison | null = null;
