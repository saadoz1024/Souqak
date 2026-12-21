import type { FactoryDirectory } from "../../lib/demo-discovery-contract.ts";

export const blankDraft = {
  productType: "",
  description: "",
  quantity: "",
  additionalNotes: "",
  delivery: "",
  packaging: "",
  notes: "",
};

export type ManufacturingDraft = typeof blankDraft;
export type DraftField = keyof ManufacturingDraft;
export type DraftErrorField = "productType" | "description" | "quantity" | "delivery";

function decimalDigits(value: string) {
  return value.trim()
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - "٠".charCodeAt(0)))
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - "۰".charCodeAt(0)));
}

export function draftErrors(draft: ManufacturingDraft): DraftErrorField[] {
  const errors: DraftErrorField[] = [];
  if (!draft.productType.trim()) errors.push("productType");
  if (!draft.description.trim()) errors.push("description");

  const quantity = decimalDigits(draft.quantity);
  if (!/^\d+$/.test(quantity) || !Number.isSafeInteger(Number(quantity)) || Number(quantity) <= 0) {
    errors.push("quantity");
  }

  if (draft.delivery) {
    const date = new Date(draft.delivery);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.delivery) ||
        draft.delivery.startsWith("0000") ||
        !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== draft.delivery) {
      errors.push("delivery");
    }
  }
  return errors;
}

export function selectedFactory(directory: FactoryDirectory | null, id: string | null) {
  if (!directory || !id) return undefined;
  const matches = directory.items.filter(factory => factory.id === id);
  return matches.length === 1 ? matches[0] : undefined;
}

export type DirectoryLoad = () => Promise<FactoryDirectory | null>;
type DirectoryValue = FactoryDirectory | "denied" | "failed";
export type DirectoryResponse = { load: DirectoryLoad; revision: number; value: DirectoryValue };

export function currentDirectoryResult(response: DirectoryResponse | undefined, load: DirectoryLoad, revision: number) {
  return response?.load === load && response.revision === revision ? response.value : "loading";
}
