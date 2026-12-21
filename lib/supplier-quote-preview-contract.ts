export const supplierPreviewQuoteId = "quote-boxes";

export type PreviewLine = {
  id: string;
  label: { ar: string; en: string };
  quantity: number;
  unitPriceHalalas: number | null;
  quantityEditable: boolean;
  unitPriceEditable: boolean;
};

export type PreviewEdit = {
  lineId: string;
  quantity?: number;
  unitPriceHalalas?: number;
};

export type PreviewResult =
  | { status: "missing-price" }
  | {
      status: "calculated";
      lines: {
        id: string;
        quantity: number;
        unitPriceHalalas: number;
        lineTotalHalalas: number;
      }[];
      totalHalalas: number;
    };

export type QuotePreview = {
  quoteId: string;
  lines: PreviewLine[];
  revision: string;
  result: PreviewResult;
};
