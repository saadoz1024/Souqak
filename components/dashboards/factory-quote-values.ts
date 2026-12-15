function digits(value: string) {
  return value.trim().replace(/[٠-٩۰-۹]/g, digit =>
    String(digit.charCodeAt(0) - (digit <= "٩" ? "٠" : "۰").charCodeAt(0)),
  );
}

function positiveInteger(value: string) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

export function parseQuoteTotal(value: string) {
  const parts = /^(\d+)(?:[.٫](\d{1,2}))?$/.exec(digits(value));
  if (!parts) return null;
  const [, whole, fraction = ""] = parts;
  return positiveInteger(whole + fraction.padEnd(2, "0"));
}

export function parseQuoteQuantity(value: string) {
  const whole = digits(value);
  return /^\d+$/.test(whole) ? positiveInteger(whole) : null;
}

export function formatQuoteTotal(halalas: number, lang: "ar" | "en") {
  const locale = lang === "ar" ? "ar-SA-u-nu-arab" : "en";
  const fraction = halalas % 100;
  // Format the two integer parts separately to preserve every halala at the safe limit.
  const whole = new Intl.NumberFormat(locale).format((halalas - fraction) / 100);
  const decimal = new Intl.NumberFormat(locale, { minimumIntegerDigits: 2 }).format(fraction);
  return whole + (lang === "ar" ? "٫" : ".") + decimal;
}
