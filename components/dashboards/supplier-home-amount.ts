import { halalasToSar } from "./supplier-quote-preview-client.ts";

export function formatSupplierAmount(value: number, lang: "ar" | "en") {
  const locale = lang === "ar" ? "ar-SA-u-nu-latn" : "en";
  const formatted = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
    .format(halalasToSar(value) as Intl.StringNumericLiteral);
  return formatted + (lang === "ar" ? " ر.س" : " SAR");
}
