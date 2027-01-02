export const productReviewSteps = ["basics", "images", "pricing", "shipping"] as const;
export type ProductReviewStep = (typeof productReviewSteps)[number];

export function productReviewStep(value: unknown) {
  return productReviewSteps.find(step => step === value);
}

function reviewNumber(value: string) {
  return value.trim().replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15)).replace("٫", ".");
}

export function validReviewPrice(value: string) {
  const number = reviewNumber(value);
  return /^\d+(?:\.\d{1,2})?$/.test(number) && /[1-9]/.test(number);
}

export function validReviewStock(value: string) {
  return /^\d+$/.test(reviewNumber(value));
}
