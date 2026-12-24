// The words the editor shows for lib/site-blocks.ts. That file says what exists; here everything only gets its name.
// tests/site-editor.test.ts fails when something there has no name here, or the other way round.
import type { Locale, Text } from "./catalog.ts";
import { limits, type BlockName } from "./site-blocks.ts";

const w = (ar: string, en: string): Text => ({ ar, en });

export const blockWords: Record<BlockName, Text> = {
  SqHeader: w("رأس الصفحة الكبير", "Large header"), SqBanner: w("بانر", "Banner"), SqCats: w("أقسام مصورة", "Picture categories"),
  SqTwo: w("بانران", "Two banners"), SqDeals: w("عروض المنتجات", "Product offers"), SqTiles: w("مربعات", "Tiles"),
  SqFooter: w("أسفل الصفحة الكبير", "Large footer"), MgHero: w("واجهة مضيئة", "Glowing opening"), MgBento: w("شبكة صور", "Picture grid"),
  MgMarquee: w("منتجات تتحرك", "Moving products"), MgNumbers: w("أرقام تعد", "Counting numbers"), Bar: w("شريط إعلان", "Notice bar"),
  Header: w("رأس الصفحة", "Header"), Footer: w("أسفل الصفحة", "Footer"), Box: w("صندوق", "Box"), Columns: w("عمودان", "Two columns"),
  Free: w("لوحة حرة", "Free board"), Space: w("مسافة", "Space"), Line: w("خط فاصل", "Line"), Heading: w("عنوان", "Heading"),
  Words: w("نص", "Text"), Button: w("زر", "Button"), Picture: w("صورة", "Picture"), List: w("قائمة", "List"),
  Hero: w("واجهة كبيرة", "Large opening"), Products: w("منتجات", "Products"), Categories: w("تصنيفات", "Categories"),
  Offer: w("عرض خاص", "Special offer"), Trust: w("مزايا المتجر", "Store advantages"), Slides: w("شرائح", "Slides"),
  Questions: w("أسئلة شائعة", "Common questions"), Marquee: w("نص متحرك", "Moving text"), Numbers: w("أرقام", "Numbers"),
};

/** The order in the list of blocks to add. */
export const blockGroups: { id: string; words: Text; blocks: BlockName[] }[] = [
  { id: "page", words: w("إطار الصفحة", "Page frame"), blocks: ["SqHeader", "Header", "Bar", "SqFooter", "Footer"] },
  { id: "open", words: w("واجهات وبانرات", "Openings and banners"), blocks: ["SqBanner", "SqTwo", "SqTiles", "Hero", "MgHero", "Slides", "Offer"] },
  { id: "shop", words: w("المنتجات", "Products"), blocks: ["SqDeals", "Products", "MgMarquee", "SqCats", "Categories"] },
  { id: "basic", words: w("نصوص وصور", "Text and pictures"), blocks: ["Heading", "Words", "Button", "Picture", "List", "MgBento"] },
  { id: "trust", words: w("ثقة ومعلومات", "Trust and information"), blocks: ["Trust", "Questions", "Numbers", "MgNumbers", "Marquee"] },
  { id: "layout", words: w("تقسيم الصفحة", "Layout"), blocks: ["Box", "Columns", "Free", "Space", "Line"] },
];

/** By field, or by "Block.field" where one block needs its own word. */
export const fieldWords: Record<string, Text> = {
  accent: w("كلمات ملونة", "Coloured words"), "root.accent": w("لون المتجر", "Store colour"),
  fontAr: w("خط العربية", "Arabic font"), fontEn: w("خط الإنجليزية", "English font"),
  links: w("الروابط", "Links"), title: w("العنوان", "Title"), to: w("يؤدي إلى", "Leads to"), search: w("البحث", "Search"),
  basket: w("السلة", "Basket"), follow: w("زر المتابعة", "Follow button"), chat: w("زر المحادثة", "Chat button"),
  branches: w("الفروع", "Branches"), share: w("المشاركة", "Share"), hint: w("نص خانة البحث", "Words in the search box"),
  text: w("النص", "Text"), words: w("النص", "Text"), value: w("النص", "Text"), "MgNumbers.value": w("الرقم", "Number"),
  button: w("كلمات الزر", "Words on the button"), pic: w("الصورة", "Picture"), tone: w("لون البانر", "Banner colour"),
  rows: w("العناصر", "Items"), pick: w("أي منتجات", "Which products"), products: w("المنتجات المختارة", "Chosen products"),
  count: w("كم منتجًا", "How many products"), endsAt: w("ينتهي العرض في", "Offer ends at"), cols: w("الأعمدة", "Columns"),
  note: w("السطر الأخير", "Last line"), wide: w("عريض", "Wide"), speed: w("ثواني الدورة", "Seconds for one round"),
  back: w("بالاتجاه المعاكس", "Other direction"), items: w("المحتوى", "Content"), first: w("العمود الأول", "First column"),
  second: w("العمود الثاني", "Second column"), ratio: w("المقاس", "Shape"), "Columns.ratio": w("عرض العمودين", "Width of the columns"),
  pieces: w("القطع", "Pieces"), kind: w("الشكل", "Style"), "Free.kind": w("النوع", "Kind"), x: w("من اليسار %", "From the left %"),
  y: w("من الأعلى %", "From the top %"), w: w("العرض %", "Width %"), size: w("حجم الخط", "Letter size"), "Space.size": w("الارتفاع", "Height"),
  level: w("حجم العنوان", "Size of the heading"), alt: w("وصف الصورة لمن لا يراها", "Description for people who cannot see it"),
  fit: w("القص", "Cropping"), row: w("في كل صف", "In each row"), price: w("إظهار السعر", "Show the price"),
  badge: w("كلمة على الصورة", "Word on the picture"), code: w("رمز الخصم", "Discount code"),
};

export const lookWords: Record<string, Text> = {
  width: w("أقصى عرض", "Largest width"), minh: w("أقل ارتفاع", "Smallest height"), pt: w("داخلي أعلى", "Inside, top"),
  pb: w("داخلي أسفل", "Inside, bottom"), ps: w("داخلي بداية", "Inside, start"), pe: w("داخلي نهاية", "Inside, end"),
  mt: w("خارجي أعلى", "Outside, top"), mb: w("خارجي أسفل", "Outside, bottom"), cols: w("عدد الأعمدة", "Columns"),
  gap: w("المسافة بين القطع", "Space between"), ai: w("محاذاة عمودية", "Vertical place"), self: w("مكان القطعة", "Place of the block"),
  order: w("الترتيب", "Order"), sticky: w("يبقى في الأعلى", "Stays at the top"), font: w("الخط", "Font"), fs: w("حجم الخط", "Letter size"),
  fw: w("سماكة الخط", "Letter weight"), lh: w("ارتفاع السطر", "Line height"), ta: w("محاذاة النص", "Text place"),
  col: w("لون النص", "Text colour"), bg: w("لون الخلفية", "Background"), bg2: w("لون التدرج", "Second colour"),
  ang: w("زاوية التدرج", "Direction of the colours"), op: w("الوضوح", "Strength"), bw: w("سماكة الإطار", "Edge width"),
  bs: w("نوع الإطار", "Kind of edge"), bc: w("لون الإطار", "Edge colour"), r: w("استدارة الزوايا", "Round corners"),
  sh: w("الظل", "Shadow"), rot: w("تدوير", "Turn"), sc: w("تكبير", "Enlarge"), hov: w("عند مرور المؤشر", "Under the pointer"),
  ent: w("عند الظهور", "When it appears"), hide: w("إخفاء", "Hide"),
};
export const lookGroups: { words: Text; fields: string[] }[] = [
  { words: w("الحجم والمسافة", "Size and space"), fields: ["width", "minh", "pt", "pb", "ps", "pe", "mt", "mb"] },
  { words: w("الترتيب", "Arrangement"), fields: ["cols", "gap", "ai", "self", "order", "sticky", "hide"] },
  { words: w("النص", "Text"), fields: ["font", "fs", "fw", "lh", "ta", "col"] },
  { words: w("الخلفية", "Background"), fields: ["bg", "bg2", "ang", "op"] },
  { words: w("الإطار والظل", "Edge and shadow"), fields: ["bw", "bs", "bc", "r", "sh"] },
  { words: w("الحركة", "Movement"), fields: ["rot", "sc", "hov", "ent"] },
];

/** By choice, or by "field.choice" where the same name means something else. */
export const choiceWords: Record<string, Text> = {
  dark: w("ليلي", "Dark"), purple: w("بنفسجي", "Purple"), soft: w("رمادي فاتح", "Light grey"), sand: w("رملي", "Sand"),
  newest: w("الأحدث", "The newest"), chosen: w("أختارها بنفسي", "I choose them"),
  equal: w("متساويان", "Equal"), "wide-first": w("الأول أعرض", "First is wider"), "narrow-first": w("الثاني أعرض", "Second is wider"),
  text: w("نص", "Text"), pic: w("صورة", "Picture"), h1: w("كبير", "Large"), h2: w("متوسط", "Medium"), h3: w("صغير", "Small"),
  full: w("ممتلئ", "Filled"), line: w("إطار فقط", "Edge only"), contain: w("الصورة كاملة", "Whole picture"), cover: w("تملأ المكان", "Fills the place"),
  square: w("مربع", "Square"), wide: w("عريض", "Wide"), tall: w("طويل", "Tall"),
  start: w("البداية", "Start"), center: w("الوسط", "Middle"), end: w("النهاية", "End"), stretch: w("تمدد", "Stretch"),
  "readex-pro": w("ريدكس برو", "Readex Pro"), alexandria: w("الإسكندرية", "Alexandria"), inter: w("إنتر", "Inter"), "inter-tight": w("إنتر تايت", "Inter Tight"),
  solid: w("متصل", "Solid"), dashed: w("متقطع", "Dashes"), dotted: w("نقاط", "Dots"),
  none: w("بدون", "None"), lift: w("يرتفع", "Lifts"), grow: w("يكبر", "Grows"), fade: w("يبهت", "Fades"), rise: w("يصعد", "Rises"), zoom: w("يقترب", "Comes closer"),
};

export const targetWords: Record<string, Text> = {
  home: w("الصفحة الرئيسية", "Home page"), basket: w("السلة", "Basket"), branches: w("الفروع", "Branches"), product: w("منتج", "A product"),
  category: w("تصنيف", "A category"), policy: w("سياسة المتجر", "A store policy"), section: w("قسم في هذه الصفحة", "A section of this page"),
  contact: w("التواصل مع المتجر", "The store's contact"),
};
export const policyWords: Record<string, Text> = { returns: w("الاسترجاع", "Returns"), shipping: w("الشحن", "Shipping"), privacy: w("الخصوصية", "Privacy") };
export const contactWords: Record<string, Text> = { phone: w("الهاتف", "Phone"), whatsapp: w("واتساب", "WhatsApp"), email: w("البريد الإلكتروني", "E-mail") };

export const nameOf = (words: Record<string, Text>, field: string, lang: Locale, owner?: string): string =>
  (words[`${owner}.${field}`] ?? words[field])?.[lang] ?? field;

const mistakes: Record<string, Text> = {
  too_long: w("أطول من المسموح", "is too long"), too_many: w("أكثر من المسموح", "is more than allowed"), required: w("مطلوب", "is needed"),
  duplicate: w("مكرر", "is there twice"),
};

/** What is wrong with the store's own details, which go out with the first publication. */
const storeMistakes: Record<string, Text> = {
  "profile.name": w("اكتب اسم المتجر.", "Write the store's name."),
  "profile.handle": w("اكتب من 3 إلى 40 حرفًا إنجليزيًا صغيرًا أو رقمًا، وشرطة واحدة بين الكلمات.", "Write 3 to 40 small English letters or digits, with one hyphen between words."),
  "profile.handle taken": w("هذا الرابط مأخوذ. اكتب رابطًا آخر.", "This link is taken. Write another one."),
  "profile.handle too_many": w("استعمل متجرك أكبر عدد من الروابط. اكتب واحدًا سبق أن استعمله.", "Your store has used the largest number of links. Write one that it had before."),
  "profile.logoFileId": w("شعار المتجر لم يعد موجودًا.", "The store's logo no longer exists."),
  "profile.coverFileId": w("صورة الغلاف لم تعد موجودة.", "The cover picture no longer exists."),
};

/** "Banner, title: is too long" for a path such as "content.0.props.title". */
export function mistakeWords(path: string, code: string, page: unknown, lang: Locale): string {
  const what = (mistakes[code] ?? w("قيمة غير صالحة", "is not a valid value"))[lang];
  const own = storeMistakes[`${path} ${code}`] ?? storeMistakes[path];
  if (own) return own[lang];
  if (path === "data") return lang === "ar" ? `الصفحة: ${code === "too_long" ? `أكبر من ${limits.bytes / 1000} كيلوبايت` : what}` : `The page ${what}`;
  if (/^(product|file)\./.test(path)) return lang === "ar" ? "منتج أو صورة لم تعد في متجرك" : "A product or picture that is no longer in your store";
  let at: unknown = page, block: BlockName | undefined, field = "";
  for (const part of path.split(".")) {
    at = (at as Record<string, unknown> | undefined)?.[part];
    const type = (at as { type?: unknown } | undefined)?.type;
    if (typeof type === "string" && Object.hasOwn(blockWords, type)) block = type as BlockName;
    if (!/^\d+$/.test(part) && !["content", "props", "ar", "en", "all", "phone", "look", "root"].includes(part)) field = part;
  }
  const named = path.includes(".look.") ? lookWords[field]?.[lang] : fieldWords[field] && nameOf(fieldWords, field, lang, block ?? "root");
  return [block ? blockWords[block][lang] : "", named ?? ""].filter(Boolean).join(lang === "ar" ? "، " : ", ") + ": " + what;
}
