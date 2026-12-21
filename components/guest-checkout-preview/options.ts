export const previewDeliveryOptions = {
  standard: { ar: "توصيل عادي تجريبي", en: "Sample standard delivery" },
  express: { ar: "توصيل سريع تجريبي", en: "Sample express delivery" },
} as const;

type PreviewDelivery = keyof typeof previewDeliveryOptions;

export function validatePreviewDelivery(
  value: unknown,
): PreviewDelivery | null {
  if (value === "standard" || value === "express") return value;
  return null;
}
