import type { DemoItem, DemoTab, FactoryRequestSpecifications } from "./demo-contract.ts";

type FactoryFixtureTab = Omit<DemoTab, "items"> & {
  items: (DemoItem & { factorySpecifications?: FactoryRequestSpecifications })[];
};

export const factoryTabs: FactoryFixtureTab[] = [
  {
    id: "requests",
    label: { ar: "طلبات التصنيع", en: "Manufacturing requests" },
    items: [
      {
        id: "r1", status: "open", date: "2026-12-13",
        title: { ar: "دفعة أكواب خزفية زرقاء", en: "Blue ceramic mug batch" },
        detail: {
          ar: "طلاء أزرق لامع من الخارج وأبيض من الداخل، مع فاصل كرتوني بين الأكواب.",
          en: "Glossy blue exterior and white interior, with cardboard dividers between mugs.",
        },
        quantity: 180,
      },
      {
        id: "request-trays", status: "new", date: "2026-12-13",
        title: { ar: "صواني تقديم مستديرة", en: "Round serving trays" },
        detail: {
          ar: "خشب زان بحافة مرتفعة ومقابض محفورة على الجانبين.",
          en: "Beechwood with a raised rim and recessed handles on both sides.",
        },
        quantity: 72,
      },
      {
        id: "request-pot", status: "review", date: "2026-12-12",
        title: { ar: "أحواض زراعة صغيرة", en: "Small plant pots" },
        detail: {
          ar: "تجري مراجعة قطر فتحة التصريف ومدى ملاءمة الطبق للقاعدة.",
          en: "The drainage hole diameter and saucer fit are under review.",
        },
        quantity: 156,
      },
      {
        id: "request-bags", status: "ready", date: "2026-12-10",
        title: { ar: "أكياس قماشية برباط", en: "Drawstring cloth bags" },
        detail: {
          ar: "اكتملت مواصفات النسيج والطباعة بلون واحد وأصبح الطلب جاهزًا للتسعير.",
          en: "The weave and single-colour print are specified and ready for pricing.",
        },
        quantity: 420,
        factorySpecifications: {
          sizes: "20 × 25 cm",
          color: { ar: "بيج", en: "Beige" },
          fabric: { ar: "قماش قطني منسوج", en: "Woven cotton" },
          print: { ar: "طباعة بلون واحد", en: "Single-colour print" },
        },
      },
      {
        id: "request-box", status: "completed", date: "2026-12-08",
        title: { ar: "علب هدايا قابلة للطي", en: "Folding gift boxes" },
        detail: {
          ar: "اكتمل فحص طيات العلب وثبات الأغطية قبل التغليف.",
          en: "The folds and lid fit were checked before packing.",
        },
        quantity: 360,
      },
      {
        id: "request-hooks", status: "review", date: "2026-12-06",
        title: { ar: "خطافات خشبية للحائط", en: "Wooden wall hooks" },
        detail: {
          ar: "تجري مطابقة المسافة بين فتحات التثبيت مع قالب الحفر.",
          en: "Mounting hole spacing is being checked against the drilling template.",
        },
        quantity: 96,
      },
      {
        id: "request-lids", status: "ready", date: "2026-12-01",
        title: { ar: "أغطية فلين للمرطبانات", en: "Cork jar lids" },
        detail: {
          ar: "اكتملت قياسات الفوهة لاختيار سماكة الفلين المناسبة لكل مقاس.",
          en: "The jar openings have been measured to select the cork thickness for each size.",
        },
        quantity: 240,
      },
      {
        id: "request-labels", status: "completed", date: "2026-11-25",
        title: { ar: "بطاقات تعليق ورقية", en: "Paper hang tags" },
        detail: {
          ar: "اكتملت طباعة البطاقات على ورق معاد التدوير وتثقيبها للربط.",
          en: "The tags were printed on recycled paper and punched for stringing.",
        },
        quantity: 850,
      },
      {
        id: "request-stands", status: "completed", date: "2026-11-07",
        title: { ar: "حوامل عرض مكتبية", en: "Desktop display stands" },
        detail: {
          ar: "اكتمل تجميع القواعد وتركيب الشرائط المانعة للانزلاق.",
          en: "The bases were assembled and fitted with non-slip strips.",
        },
        quantity: 64,
      },
      {
        id: "request-sleeves", status: "completed", date: "2026-08-15",
        title: { ar: "أغلفة واقية للدفاتر", en: "Protective notebook sleeves" },
        detail: {
          ar: "اكتملت خياطة الحواف وفحص البطانة الداخلية.",
          en: "Edge stitching and lining inspection are complete.",
        },
        quantity: 135,
      },
    ],
  },
  {
    id: "quotes",
    label: { ar: "عروض الأسعار", en: "Quotes" },
    items: [
      {
        id: "quote-bags", status: "new", date: "2026-12-13",
        title: { ar: "تسعير الأكياس القماشية", en: "Cloth bag quote" },
        detail: {
          ar: "يشمل التقدير التوضيحي القص والخياطة والطباعة على وجه واحد.",
          en: "The illustrative estimate covers cutting, stitching and printing on one side.",
        },
        quantity: 420,
        amountHalalas: 302400,
      },
      {
        id: "quote-lids", status: "processing", date: "2026-12-11",
        title: { ar: "تسعير أغطية الفلين", en: "Cork lid quote" },
        detail: {
          ar: "تجري مراجعة تكلفة القص لكل مقاس قبل استكمال التقدير.",
          en: "Cutting costs for each size are under review before the estimate is finalised.",
        },
        quantity: 240,
      },
      {
        id: "quote-box", status: "completed", date: "2026-12-07",
        title: { ar: "تقدير تكلفة علب الهدايا", en: "Gift box estimate" },
        detail: {
          ar: "يشمل التقدير التوضيحي قص الورق المقوّى وتجهيزه للطي.",
          en: "The illustrative estimate includes cutting and scoring the cardboard.",
        },
        quantity: 360,
        amountHalalas: 162000,
      },
      {
        id: "quote-wrap", status: "cancelled", date: "2026-11-22",
        title: { ar: "تسعير أشرطة التغليف", en: "Packaging ribbon quote" },
        detail: {
          ar: "أُلغي التقدير بعد تغيير عرض الشريط ونوع النسيج.",
          en: "The estimate was cancelled after the ribbon width and weave changed.",
        },
      },
    ],
  },
  {
    id: "products",
    label: { ar: "المنتجات", en: "Products" },
    items: [
      {
        id: "p1", status: "available", date: "2026-12-13",
        title: { ar: "كوب خزفي أزرق", en: "Blue ceramic mug" },
        detail: {
          ar: "كوب بمقبض مستدير وطلاء أزرق لامع، متاح للتغليف الفردي.",
          en: "A round-handled mug with a glossy blue glaze, available for individual packing.",
        },
        quantity: 132,
      },
      {
        id: "product-pot", status: "low", date: "2026-12-12",
        title: { ar: "حوض زراعة مع طبق", en: "Plant pot with saucer" },
        detail: {
          ar: "بقيت كمية محدودة من المقاس الصغير بطلاء رملي غير لامع.",
          en: "Limited stock remains in the small size with a matte sand finish.",
        },
        quantity: 6,
      },
      {
        id: "product-box", status: "available", date: "2026-12-08",
        title: { ar: "علبة هدايا مسطحة", en: "Flat-pack gift box" },
        detail: {
          ar: "علبة من ورق مقوّى تصل مسطحة وتُطوى دون لاصق.",
          en: "The cardboard box packs flat and folds into shape without adhesive.",
        },
        quantity: 288,
      },
      {
        id: "product-stand", status: "low", date: "2026-11-07",
        title: { ar: "حامل عرض مائل", en: "Angled display stand" },
        detail: {
          ar: "المخزون المتبقي من الحوامل ذات القاعدة الضيقة فقط.",
          en: "Only the narrow-base version remains in stock.",
        },
        quantity: 4,
      },
    ],
  },
  {
    id: "notifications",
    label: { ar: "الإشعارات", en: "Notifications" },
    items: [
      {
        id: "notice-trays", status: "unread", date: "2026-12-13",
        title: { ar: "طلب تصنيع جديد", en: "New manufacturing request" },
        detail: {
          ar: "يتضمن طلب الصواني المستديرة مواصفات الحافة والمقابض.",
          en: "The round tray request includes rim and handle specifications.",
        },
      },
      {
        id: "notice-pots", status: "unread", date: "2026-12-12",
        title: { ar: "انخفاض مخزون الأحواض", en: "Plant pot stock is low" },
        detail: {
          ar: "اقترب مخزون الأحواض الصغيرة المزودة بطبق من النفاد.",
          en: "Small pots with matching saucers are nearly out of stock.",
        },
      },
      {
        id: "notice-bags", status: "read", date: "2026-12-10",
        title: { ar: "الأكياس جاهزة للتسعير", en: "Bags ready for pricing" },
        detail: {
          ar: "اكتملت مراجعة مواصفات الطباعة على الأكياس القماشية.",
          en: "The print specifications for the cloth bags have been reviewed.",
        },
      },
      {
        id: "notice-labels", status: "read", date: "2026-11-25",
        title: { ar: "اكتمال دفعة البطاقات", en: "Hang tag batch complete" },
        detail: {
          ar: "انتهى فحص جودة الطباعة ومواضع الثقوب في البطاقات.",
          en: "Print quality and hole placement checks are complete.",
        },
      },
    ],
  },
];
