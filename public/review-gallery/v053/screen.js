"use strict";

(() => {
  const button = document.querySelector("#language");
  const targets = [...document.querySelectorAll("[data-text]")];
  // The markup is the Arabic copy, so the page stays complete without scripts.
  const arabic = new Map(
    targets.map((target) => [target.dataset.text, target.textContent]),
  );
  const english = new Map(
    Object.entries({
      title: "Vendor overview: expanded arrangement preview",
      heading: "Vendor overview: expanded arrangement",
      orders: "Order summary",
      newOrders: "New orders",
      completed: "Completed orders",
      inProgress: "In progress",
      payments: "Payments",
      pending: "Pending transfer",
      available: "Available balance",
      currency: "SAR",
    }),
  );

  button.addEventListener("click", () => {
    const toEnglish = document.documentElement.lang === "ar";
    const copy = toEnglish ? english : arabic;
    document.documentElement.lang = toEnglish ? "en" : "ar";
    document.documentElement.dir = toEnglish ? "ltr" : "rtl";
    for (const target of targets)
      target.textContent = copy.get(target.dataset.text);
    // The button names the other language in that language.
    button.textContent = toEnglish ? "العربية" : "English";
    button.lang = toEnglish ? "ar" : "en";
    button.dir = toEnglish ? "rtl" : "ltr";
  });

  button.hidden = false;
})();
