import type { Locale } from "../../lib/catalog";
import type { DraftForm, StepProps } from "../../lib/supplier-manufacturing-draft";

/** SUP-019 owns this file. While this is false the page has no delivery step, and saved delivery values stay as they are. */
export const deliveryOpen: boolean = false;

/** wishedOn, speed, packaging and requirements. It stays in the page while another step shows, so a half-typed day stays too. */
export function DeliveryStep(_: StepProps) {
  return null;
}

/** The lines of the review: `div`s with `dt` and `dd`, inside the `dl` of the page. */
export function DeliveryReview(_: { lang: Locale; form: DraftForm }) {
  return null;
}
