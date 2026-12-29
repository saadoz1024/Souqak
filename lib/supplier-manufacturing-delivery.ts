import type { DraftDay, DraftErrors, DraftForm } from "./supplier-manufacturing-draft.ts";

/** SUP-019 owns this file: the checks of wishedOn, speed, packaging and requirements. checkDraft() calls it, whether or not the step is
 * open yet, so whatever a saved draft already holds must pass. The keys are the names of the fields. */
export function checkDelivery(_form: DraftForm, _day: DraftDay): DraftErrors {
  return {};
}
