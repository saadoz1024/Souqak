export const storefrontPages = {
  terms: { ar: "الشروط والأحكام", en: "Terms and Conditions" },
  privacy: { ar: "سياسة الخصوصية", en: "Privacy Policy" },
  returns: { ar: "سياسة الإرجاع والاسترداد", en: "Returns and Refunds Policy" },
  about: { ar: "عن سوقك", en: "About Souqak" },
};

export type StorefrontPage = keyof typeof storefrontPages;
