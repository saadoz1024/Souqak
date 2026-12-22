"use strict";

// Synthetic copy. Nothing is stored or sent; a reload restores the empty fields.
const copy = {
  ar: {
    title: "إضافة منتج جديد",
    products: "المنتجات",
    step1: "المعلومات الأساسية",
    step2: "الصور",
    step3: "السعر والمخزون",
    step4: "الشحن والنشر",
    preview: "معاينة المنتج",
    price: "849.99 دولار",
    sample: "ساعة رجالية جلد فاخرة",
    summary:
      "كرسي تناول الطعام أوسلو يجمع بين التصميم الاسكندنافي البسيط والراحة اليومية. إطاره الخشبي الصلب ومقعده المبطّن الناعم يخلق ...",
    cart: "أضف إلى السلة",
    save: "حفظ كمسودة",
    next: "التالي",
    category: "التصنيف",
    brand: "العلامة التجارية",
    quantity: "الكمية المتاحة",
    weightRow: "وزن المنتح",
    watches: "الساعات",
    sampleBrand: "علامة تجريبية",
    units: "25 قطعة",
    kilograms: "0.25 كجم",
    details: "أضف التفاصيل الأساسية لمنتجك",
    productName: "اسم المنتج",
    example: "مثال: ساعة رجالية جلد فاخر",
    fullTitle: "العنوان الكامل",
    description: "اكتب وصفاً واضحاً ومفصلاً عن المنتج ...",
    tip: "نصيحة",
    advice: "اكتب وصفا يوضح فوائد المنتج ليسهل على العميل الشراء.",
    chooseCategory: "اختر التصنيف",
    optionalBrand: "العلامة التجارية (اختياري)",
    chooseBrand: "اختر العلامة التجارية",
    specs: "مواصفات سريعة (اختياري )",
    specsHelp: "أضف أهم مواصفات المنتج لعرضها في صفحة المنتج",
    color: "اللون",
    black: "أسود",
    brown: "بني",
    size: "المقاس",
    material: "الخامة",
    weight: "الوزن",
    addSpec: "إضافة مواصفة",
    notice: "الحفظ والتالي غير متاحين في هذه المعاينة.",
    specsReason: "إضافة المواصفات غير متاحة في هذه المعاينة.",
    cartReason: "الإضافة إلى السلة غير متاحة في هذه المعاينة.",
  },
  en: {
    title: "Add a new product",
    products: "Products",
    step1: "Basic information",
    step2: "Images",
    step3: "Price and inventory",
    step4: "Shipping and publishing",
    preview: "Product preview",
    price: "$849.99",
    sample: "Luxury leather watch",
    summary:
      "The Oslo dining chair brings together simple Scandinavian design and everyday comfort. Its solid wooden frame and soft padded seat ...",
    cart: "Add to cart",
    save: "Save as draft",
    next: "Next",
    category: "Category",
    brand: "Brand",
    quantity: "Available quantity",
    weightRow: "Product weight",
    watches: "Watches",
    sampleBrand: "Sample brand",
    units: "25 units",
    kilograms: "0.25 kg",
    details: "Add the basic details for your product",
    productName: "Product name",
    example: "Example: Luxury leather watch",
    fullTitle: "Full title",
    description: "Write a clear, detailed description of the product ...",
    tip: "Tip",
    advice: "Describe the product’s benefits to help customers decide.",
    chooseCategory: "Choose a category",
    optionalBrand: "Brand (optional)",
    chooseBrand: "Choose a brand",
    specs: "Quick specifications (optional)",
    specsHelp: "Add key specifications to show on the product page",
    color: "Color",
    black: "Black",
    brown: "Brown",
    size: "Size",
    material: "Material",
    weight: "Weight",
    addSpec: "Add specification",
    notice: "Saving and the next step are unavailable in this preview.",
    specsReason: "Adding specifications is unavailable in this preview.",
    cartReason: "Adding to the cart is unavailable in this preview.",
  },
};

// The page is written in Arabic. These are the texts of the shared page frame.
const frameEnglish = {
  مول: "Mall",
  عضويتنا: "Our membership",
  "من نحن": "About us",
  "اتصل بنا": "Contact us",
  "اكواد خصم": "Discount codes",
  "روابط الموقع": "Site links",
  "معاينة ببيانات تجريبية: التنقل والبحث والسلة والإشعارات والحساب غير متاحة.":
    "Preview with fictional data: navigation, search, cart, notifications and account are unavailable.",
  "مكان شعار المتجر": "Store logo placeholder",
  "البحث في المتجر": "Search the store",
  "ابحث عن منتج أو علامة تجارية هنا": "Search for a product or brand",
  "جميع الفئات": "All categories",
  "السلة، 0": "Cart, 0",
  "الإشعارات، 0": "Notifications, 0",
  الحساب: "Account",
  "لوحة التحكم": "Dashboard",
  الرئيسية: "Home",
  الطلبات: "Orders",
  المنتجات: "Products",
  الموردين: "Suppliers",
  الاستثمار: "Investment",
  المصانع: "Factories",
  "المنتجات الرقمية": "Digital products",
  "الفئات والسمات": "Categories and attributes",
  العملاء: "Customers",
  المحفظة: "Wallet",
  "شراء من متاجر اخرى": "Buy from other stores",
  "إعدادات المتجر": "Store settings",
  "تسجيل الخروج": "Sign out",
  "مسار الصفحة": "Breadcrumb",
  "مكان صورة المنتج": "Product photo placeholder",
};

function translateToEnglish() {
  const english = copy.en;
  document.documentElement.lang = "en";
  document.documentElement.dir = "ltr";
  document.title = english.title;
  const link = document.querySelector("a.vf-lang");
  link.outerHTML =
    '<a class="vf-lang" hreflang="ar" href="?lang=ar"><span class="vf-flag"></span><span lang="ar">العربية</span></a>';
  for (const node of document.querySelectorAll("[data-t]"))
    node.textContent = english[node.dataset.t];
  for (const node of document.querySelectorAll("[data-placeholder]"))
    node.placeholder = english[node.dataset.placeholder];
  for (const node of document.querySelectorAll("[data-label]"))
    node.setAttribute("aria-label", english[node.dataset.label]);
  for (const node of document.querySelectorAll("[aria-label], [placeholder]"))
    for (const name of ["aria-label", "placeholder"]) {
      const value = frameEnglish[node.getAttribute(name)];
      if (value) node.setAttribute(name, value);
    }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    // Long lines are wrapped in the page's source.
    const value = frameEnglish[node.textContent.trim().replace(/\s+/g, " ")];
    if (value) node.textContent = value;
  }
}

if (new URLSearchParams(location.search).get("lang") === "en")
  translateToEnglish();
