"use strict";

// Synthetic copy. Nothing is stored or sent; a reload restores the empty fields.
const copy = {
  ar: {
    breadcrumb: "المنتجات / إضافة منتج جديد",
    title: "إضافة منتج جديد",
    step1: "المعلومات الأساسية",
    step2: "الصور",
    step3: "السعر والمخزون",
    step4: "الشحن والنشر",
    details: "أضف التفاصيل الأساسية لمنتجك",
    name: "اسم المنتج",
    example: "مثال: ساعة بسوار جلدي",
    fullTitle: "العنوان الكامل",
    description: "اكتب وصفاً واضحاً ومفصلاً عن المنتج...",
    tip: "نصيحة",
    advice: "اكتب وصفاً يوضح فوائد المنتج ليسهل على العميل الشراء.",
    category: "التصنيف",
    chooseCategory: "اختر التصنيف",
    watches: "الساعات",
    brand: "العلامة التجارية",
    optionalBrand: "العلامة التجارية (اختياري)",
    chooseBrand: "اختر العلامة التجارية",
    sampleBrand: "علامة تجريبية",
    specs: "مواصفات سريعة (اختياري)",
    specsHelp: "أضف أهم مواصفات المنتج لعرضها في صفحة المنتج",
    color: "اللون",
    black: "أسود",
    brown: "بني",
    addSpec: "إضافة مواصفة",
    next: "التالي",
    save: "حفظ كمسودة",
    preview: "معاينة المنتج",
    price: "٨٤٩٫٩٩ دولار",
    sample: "ساعة بسوار جلدي",
    summary: "ساعة تجريبية بقرص بسيط وسوار جلدي للاستخدام اليومي.",
    quantity: "الكمية المتاحة",
    units: "٢٥ قطعة",
    weight: "وزن المنتج",
    kilograms: "٠٫٢٥ كجم",
    cart: "أضف إلى السلة",
    notice: "معاينة محلية. يمكنك تجربة الحقول فقط.",
  },
  en: {
    breadcrumb: "Products / Add a new product",
    title: "Add a new product",
    step1: "Basic information",
    step2: "Images",
    step3: "Price and inventory",
    step4: "Shipping and publishing",
    details: "Add the basic details for your product",
    name: "Product name",
    example: "Example: Leather strap watch",
    fullTitle: "Full title",
    description: "Write a clear, detailed description of the product...",
    tip: "Tip",
    advice: "Describe the product’s benefits to help customers decide.",
    category: "Category",
    chooseCategory: "Choose a category",
    watches: "Watches",
    brand: "Brand",
    optionalBrand: "Brand (optional)",
    chooseBrand: "Choose a brand",
    sampleBrand: "Example Brand",
    specs: "Quick specifications (optional)",
    specsHelp: "Add key specifications to show on the product page",
    color: "Color",
    black: "Black",
    brown: "Brown",
    addSpec: "Add specification",
    next: "Next",
    save: "Save as draft",
    preview: "Product preview",
    price: "$849.99",
    sample: "Leather strap watch",
    summary:
      "An example watch with a simple dial and a leather strap for everyday wear.",
    quantity: "Available quantity",
    units: "25 units",
    weight: "Product weight",
    kilograms: "0.25 kg",
    cart: "Add to cart",
    notice: "Offline preview. Only the sample fields are editable.",
  },
};

const locale =
  new URLSearchParams(location.search).get("lang") === "en" ? "en" : "ar";
const text = copy[locale];

document.documentElement.lang = locale;
document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
document.title = text.title;
for (const node of document.querySelectorAll("[data-t]"))
  node.textContent = text[node.dataset.t];
for (const node of document.querySelectorAll("[data-placeholder]"))
  node.placeholder = text[node.dataset.placeholder];
for (const node of document.querySelectorAll("[data-label]"))
  node.setAttribute("aria-label", text[node.dataset.label]);
