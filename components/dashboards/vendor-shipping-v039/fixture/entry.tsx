import { useState } from "react";
import { createRoot } from "react-dom/client";
import VendorShippingV039 from "../vendor-shipping-v039.tsx";
import type { Lang } from "../copy.ts";

// ?back=1 supplies a synthetic previous screen so Cancel can be exercised safely.
const query = new URLSearchParams(location.search);

function Fixture() {
  const [lang, setLang] = useState<Lang>(
    query.get("lang") === "en" ? "en" : "ar",
  );
  const [left, setLeft] = useState(false);
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";

  if (left) {
    return (
      <main>
        <h1>Synthetic previous step</h1>
        <button type="button" autoFocus onClick={() => setLeft(false)}>
          Return to draft
        </button>
      </main>
    );
  }
  return (
    <VendorShippingV039
      lang={lang}
      onToggleLanguage={() => setLang(lang === "ar" ? "en" : "ar")}
      onCancel={query.get("back") === "1" ? () => setLeft(true) : undefined}
    />
  );
}

createRoot(document.getElementById("root")!).render(<Fixture />);
