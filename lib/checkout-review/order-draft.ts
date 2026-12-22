// The saved order draft shown on the review page.
export type OrderDraftV1 = Readonly<{
  version: 1;
  id: string;
  merchantId: string;
  currency: "SAR";
  lines: readonly Readonly<{
    productId: string;
    slug: string;
    quantity: number;
    unitHalalas: number;
    lineHalalas: number;
  }>[];
  subtotalHalalas: number;
  shippingHalalas: number | null;
  taxHalalas: number | null;
  totalHalalas: number | null;
}>;
