// The words for a wrong field, the same for every record that belongs to one person.
export type FieldError = "required" | "invalid" | "too_long" | "not_supported" | "choose_another"
  | "confirm_first" | "unchanged" | "expired";

/** The error of a value that must be there and have a given form. */
export const wrong = (value: unknown): FieldError =>
  value === undefined || value === null || value === "" ? "required" : "invalid";
