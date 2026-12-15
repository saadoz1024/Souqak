import type { ListedFactory } from "./demo-discovery-contract.ts";

export const factoryProfiles: ListedFactory[] = [
  {
    id: "folded-dune",
    listed: true,
    name: { ar: "طيات الكثبان", en: "Folded Dune" },
    city: { ar: "الرياض", en: "Riyadh" },
    capabilities: [
      { ar: "قص الكرتون بالقوالب", en: "Cardboard die cutting" },
      { ar: "طباعة العبوات", en: "Packaging printing" },
    ],
    products: [
      { ar: "صناديق شحن قابلة للطي", en: "Folding shipping cartons" },
      { ar: "فواصل كرتونية", en: "Cardboard dividers" },
    ],
    leadDays: 8,
    minimumUnits: 250,
  },
  {
    id: "loom-tide",
    listed: true,
    name: { ar: "مدّ النول", en: "Loom Tide" },
    city: { ar: "جدة", en: "Jeddah" },
    capabilities: [
      { ar: "نسج القطن", en: "Cotton weaving" },
      { ar: "تطريز الحواف", en: "Edge embroidery" },
    ],
    products: [
      { ar: "مناشف مطبخ", en: "Kitchen towels" },
      { ar: "مفارش طاولات", en: "Tablecloths" },
    ],
    leadDays: 16,
    minimumUnits: 80,
  },
  {
    id: "kiln-moon",
    listed: true,
    name: { ar: "قمر الخزف", en: "Kiln Moon" },
    city: { ar: "الطائف", en: "Taif" },
    capabilities: [
      { ar: "تشكيل الطين بالقوالب", en: "Clay molding" },
      { ar: "تزجيج الخزف", en: "Ceramic glazing" },
    ],
    products: [
      { ar: "أكواب خزفية", en: "Ceramic mugs" },
      { ar: "أطباق تقديم", en: "Serving plates" },
    ],
    leadDays: 21,
    minimumUnits: 48,
  },
  {
    id: "cedar-compass",
    listed: true,
    name: { ar: "بوصلة الأرز", en: "Cedar Compass" },
    city: { ar: "أبها", en: "Abha" },
    capabilities: [
      { ar: "تقطيع الأخشاب", en: "Wood cutting" },
      { ar: "الحفر على الخشب", en: "Wood engraving" },
    ],
    products: [
      { ar: "صواني خشبية", en: "Wooden trays" },
      { ar: "حوامل كتب", en: "Book stands" },
    ],
    leadDays: 14,
    minimumUnits: 30,
  },
  {
    id: "reed-spiral",
    listed: true,
    name: { ar: "لولب القصب", en: "Reed Spiral" },
    city: { ar: "الهفوف", en: "Hofuf" },
    capabilities: [
      { ar: "ضفر الخوص", en: "Palm leaf braiding" },
      { ar: "نسج القصب", en: "Reed weaving" },
    ],
    products: [
      { ar: "سلال تخزين", en: "Storage baskets" },
      { ar: "حصائر مائدة", en: "Placemats" },
    ],
    leadDays: 18,
    minimumUnits: 60,
  },
  {
    id: "ink-pebble",
    listed: true,
    name: { ar: "حصاة الحبر", en: "Ink Pebble" },
    city: { ar: "الدمام", en: "Dammam" },
    capabilities: [
      { ar: "طباعة الملصقات", en: "Label printing" },
      { ar: "تجليد الدفاتر", en: "Notebook binding" },
    ],
    products: [
      { ar: "ملصقات ورقية", en: "Paper labels" },
      { ar: "دفاتر مسطرة", en: "Ruled notebooks" },
    ],
    leadDays: 6,
    minimumUnits: 150,
  },
  {
    id: "felt-comet",
    listed: false,
    name: { ar: "مذنّب اللباد", en: "Felt Comet" },
    city: { ar: "تبوك", en: "Tabuk" },
    capabilities: [
      { ar: "قص اللباد", en: "Felt cutting" },
      { ar: "خياطة الحواف", en: "Edge stitching" },
    ],
    products: [
      { ar: "قواعد أكواب", en: "Coasters" },
      { ar: "حافظات أقلام", en: "Pencil cases" },
    ],
    leadDays: 10,
    minimumUnits: 100,
  },
];
