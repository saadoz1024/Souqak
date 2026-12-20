import { supplierPreviewQuoteId, type PreviewLine } from "../supplier-quote-preview-contract.ts";
import type { createSupplierQuoteCalculator } from "./supplier-quote.ts";

type CurrentQuote = NonNullable<ReturnType<Parameters<typeof createSupplierQuoteCalculator>[0]>>;
export type SupplierPreviewIdentity = Readonly<{ accountId: string; merchantId: string }>;

// This grant and assignment belong only to this synthetic supplier preview.
// They are independent of the generic supplier dashboard and its list grant.
const assignment = Object.freeze({
  accountId: "demo-user",
  merchantId: "merchant-a",
  quoteId: supplierPreviewQuoteId,
  merchantActive: true,
  membershipVersion: "supplier-preview-1",
  permission: "supplier.quote.calculate",
});

export function readSupplierPreviewQuote(identity: SupplierPreviewIdentity, quoteId: string) {
  if (identity.accountId !== assignment.accountId || identity.merchantId !== assignment.merchantId
    || !assignment.merchantActive || quoteId !== assignment.quoteId) return null;

  const { accountId, merchantId } = identity;
  const scope = { accountId, merchantId, quoteId };
  const { membershipVersion, permission } = assignment;
  const lines: PreviewLine[] = [
    {
      id: "standard-box", label: { ar: "علبة تغليف قياسية", en: "Standard packing box" },
      quantity: 80, unitPriceHalalas: 300, quantityEditable: true, unitPriceEditable: false,
    },
    {
      id: "wide-box", label: { ar: "علبة تغليف عريضة", en: "Wide packing box" },
      quantity: 10, unitPriceHalalas: null, quantityEditable: false, unitPriceEditable: true,
    },
  ];
  const current: CurrentQuote = {
    selection: { ...scope, accountActive: true, membershipVersion },
    grant: { accountId, merchantId, area: "supplier", active: true, membershipVersion, permission },
    quote: { ...scope, source: "synthetic", lines: lines.map(line => ({ ...line, ...scope })) },
  };
  return { current, lines };
}
