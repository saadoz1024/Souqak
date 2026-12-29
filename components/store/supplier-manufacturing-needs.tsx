import type { DraftForm, StepProps } from "../../lib/supplier-manufacturing-draft";
import type { Locale } from "../../lib/catalog";

/** SUP-017 fills this in after the contract commit. */
export function NeedsStep(_: StepProps) {
  return null;
}

/** SUP-017's lines of the review. */
export function NeedsReview(_: { lang: Locale; form: DraftForm }) {
  return null;
}
