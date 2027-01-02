import type { DemoItem, DemoTab } from "./demo-contract.ts";
import { comparisonMetrics } from "./demo-discovery-contract.ts";

type InvestorTab = Omit<DemoTab, "items"> & { items: (DemoItem & { listingId?: string })[] };

export type InvestorWatchlist = {
  userId: string;
  merchantId: string;
  listings: readonly {
    id: string;
    visible: boolean;
    consented: boolean;
    reportMetrics?: readonly typeof comparisonMetrics[number][];
  }[];
};

export const investorWatchlist: InvestorWatchlist = {
  userId: "demo-user",
  merchantId: "merchant-a",
  listings: [
    { id: "store-paper", visible: true, consented: true, reportMetrics: comparisonMetrics },
    { id: "store-planters", visible: true, consented: true, reportMetrics: comparisonMetrics },
    { id: "store-linen", visible: true, consented: true, reportMetrics: comparisonMetrics },
    { id: "store-lamps", visible: true, consented: true, reportMetrics: comparisonMetrics },
    { id: "store-baskets", visible: false, consented: true },
    { id: "store-stamps", visible: true, consented: true, reportMetrics: comparisonMetrics },
    { id: "store-shelving", visible: true, consented: false },
    { id: "store-travel", visible: true, consented: true, reportMetrics: comparisonMetrics },
  ],
};

export const investorTabs: InvestorTab[] = [
  {
    id: "stores",
    label: { ar: "المتاجر", en: "Stores" },
    items: [
      {
        id: "store-paper", status: "saved", date: "2026-12-13",
        title: { ar: "متجر الورق الملوّن", en: "Colour Paper Shop" },
        detail: {
          ar: "يتكرر شراء دفاتر الرسم أكثر من مجموعات البطاقات.",
          en: "Sketchbooks draw more repeat orders than card sets.",
        },
      },
      {
        id: "store-planters", status: "watching", date: "2026-12-12",
        title: { ar: "متجر أحواض الشرفات", en: "Balcony Planters" },
        detail: {
          ar: "يزداد الطلب على الأحواض المعلّقة بينما يستقر الطلب على الأحواض الأرضية.",
          en: "Hanging planters are gaining orders while floor planters hold steady.",
        },
      },
      {
        id: "store-linen", status: "saved", date: "2026-12-10",
        title: { ar: "متجر مفارش الكتان", en: "Linen Table Shop" },
        detail: {
          ar: "متوسط قيمة طلب أطقم المائدة أعلى من متوسط فئة المفارش.",
          en: "Table sets have a higher average order value than the table linen category.",
        },
      },
      {
        id: "store-lamps", status: "watching", date: "2026-12-06",
        title: { ar: "متجر مصابيح القراءة", en: "Reading Lamps" },
        detail: {
          ar: "تراجعت مرتجعات المصابيح بعد توضيح أبعاد القاعدة.",
          en: "Lamp returns fell after the base dimensions were clarified.",
        },
      },
      {
        id: "store-baskets", status: "saved", date: "2026-12-01",
        title: { ar: "متجر السلال المنسوجة", en: "Woven Baskets" },
        detail: {
          ar: "تتصدر سلال التخزين الصغيرة مبيعات المتجر هذا الشهر.",
          en: "Small storage baskets lead sales this month.",
        },
      },
      {
        id: "store-stamps", status: "watching", date: "2026-11-25",
        title: { ar: "متجر أختام الحرف", en: "Craft Stamps" },
        detail: {
          ar: "جذبت مجموعات الأختام النباتية عملاء جدد أكثر من أختام الحروف.",
          en: "Botanical stamp sets attracted more new customers than alphabet stamps.",
        },
      },
      {
        id: "store-shelving", status: "saved", date: "2026-11-07",
        title: { ar: "متجر الرفوف المعلّقة", en: "Wall Shelves" },
        detail: {
          ar: "تحسن رضا العملاء عن الرفوف المزودة بقالب للتركيب.",
          en: "Customer satisfaction improved for shelves supplied with a mounting template.",
        },
      },
      {
        id: "store-travel", status: "watching", date: "2026-08-15",
        title: { ar: "متجر منظمات السفر", en: "Travel Organisers" },
        detail: {
          ar: "بلغ الطلب على حقائب تنظيم الأمتعة ذروته في موسم السفر الصيفي.",
          en: "Demand for packing cubes peaked during the summer travel season.",
        },
      },
    ],
  },
  {
    id: "opportunities",
    label: { ar: "الفرص", en: "Opportunities" },
    items: [
      {
        id: "compare-paper", status: "new", date: "2026-12-13",
        listingId: "store-paper",
        title: { ar: "تكرار شراء القرطاسية", en: "Repeat stationery orders" },
        detail: {
          ar: "قارن تكرار شراء دفاتر الرسم بمتوسط فئة القرطاسية.",
          en: "Compare repeat orders for sketchbooks with the stationery category average.",
        },
      },
      {
        id: "compare-planters", status: "reviewed", date: "2026-12-11",
        listingId: "store-planters",
        title: { ar: "نمو فئة أحواض النباتات", en: "Planter category growth" },
        detail: {
          ar: "تركّز نمو الطلب على أحواض الشرفات المعلّقة.",
          en: "Hanging balcony planters accounted for most of the growth in orders.",
        },
      },
      {
        id: "compare-linen", status: "new", date: "2026-12-03",
        listingId: "store-linen",
        title: { ar: "أطقم المائدة والقطع المفردة", en: "Table sets and single pieces" },
        detail: {
          ar: "قارن متوسط قيمة الطلب بين الأطقم والقطع المفردة خلال الفترة نفسها.",
          en: "Compare average order value for sets and single pieces over the same period.",
        },
      },
      {
        id: "compare-shelving", status: "reviewed", date: "2026-11-07",
        listingId: "store-shelving",
        title: { ar: "مرتجعات الرفوف", en: "Shelf returns" },
        detail: {
          ar: "أظهرت المقارنة انخفاض المرتجعات للرفوف التي تتضمن دليلاً للتركيب.",
          en: "The comparison showed fewer returns for shelves with installation guides.",
        },
      },
    ],
  },
  {
    id: "notifications",
    label: { ar: "الإشعارات", en: "Notifications" },
    items: [
      {
        id: "notice-paper", status: "unread", date: "2026-12-13",
        listingId: "store-paper",
        title: { ar: "تحديث قائمة المنتجات الأكثر مبيعًا", en: "Best sellers updated" },
        detail: {
          ar: "تقدمت دفاتر الرسم في ترتيب مبيعات متجر الورق الملوّن.",
          en: "Sketchbooks moved up the sales ranking at Colour Paper Shop.",
        },
      },
      {
        id: "notice-planters", status: "unread", date: "2026-12-12",
        listingId: "store-planters",
        title: { ar: "تغيّر في نمو الطلبات", en: "Order growth changed" },
        detail: {
          ar: "تجاوز نمو طلبات الأحواض المعلّقة متوسط الفئة.",
          en: "Order growth for hanging planters exceeded the category average.",
        },
      },
      {
        id: "notice-lamps", status: "read", date: "2026-12-06",
        listingId: "store-lamps",
        title: { ar: "تحديث مقارنة المرتجعات", en: "Returns comparison updated" },
        detail: {
          ar: "تشمل المقارنة الآن مصابيح القراءة ذات القاعدة العريضة.",
          en: "The comparison now includes reading lamps with wide bases.",
        },
      },
      {
        id: "notice-stamps", status: "read", date: "2026-11-25",
        listingId: "store-stamps",
        title: { ar: "متجر جديد في قائمة المتابعة", en: "New store on the watchlist" },
        detail: {
          ar: "أصبح متجر أختام الحرف ضمن المتاجر التي تتابع أداءها.",
          en: "Craft Stamps is now on your performance watchlist.",
        },
      },
    ],
  },
];
