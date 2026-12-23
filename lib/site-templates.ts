// Souqak's ready pages. Choosing one copies it into the store's draft, so a later change here never
// changes a store. They name no product and make no promise: whatever is written here could be published
// by a store for which it is not true.
import type { Text } from "./catalog.ts";
import type { Block, BlockName, SitePage, SitePageName } from "./site-blocks.ts";

export type SiteTemplate = { id: string; page: SitePageName; name: Text; about: Text; data: SitePage };

const both = (ar: string, en: string): Text => ({ ar, en });
const page = (accent: string, content: Block[]): SitePage =>
  ({ root: { props: { accent, fontAr: "readex-pro", fontEn: "inter" } }, content });
const b = (type: BlockName, id: string, props: Record<string, unknown> = {}): Block => ({ type, props: { id, ...props } });

const shop = { title: both("تسوق الآن", "Shop now"), write: both("اكتب عرضك هنا", "Write your offer here"),
  story: both("اكتب قصة متجرك هنا", "Write the story of your store here"), newest: both("أحدث المنتجات", "Newest products") };
const newest = (count: number) => ({ pick: "newest", products: [], count });
const header = { links: [{ title: both("الرئيسية", "Home"), to: { kind: "home" } }], search: true, basket: true };
const footer = { cols: [{ title: both("المتجر", "Store"), text: "", links: [{ title: both("الرئيسية", "Home"), to: { kind: "home" } }] }], note: "" };

export const siteTemplates: readonly SiteTemplate[] = [
  { id: "souqak", page: "home", name: both("سوقك", "Souqak"), about: both("بانرات كبيرة ومنتجات كثيرة", "Large banners and many products"),
    data: page("#674096", [
      b("SqHeader", "header", header),
      b("SqBanner", "banner", { title: both("عنوان متجرك", "Your headline"), text: shop.write, button: shop.title, pic: null, tone: "dark" }),
      b("SqDeals", "newest", { title: shop.newest, ...newest(4) }),
      b("SqTwo", "two", { rows: [{ title: shop.write, tone: "purple" }, { title: shop.write, tone: "soft" }] }),
      b("SqDeals", "more", { title: both("المزيد من المنتجات", "More products"), ...newest(8) }),
      b("SqFooter", "footer", footer),
    ]) },
  { id: "motion", page: "home", name: both("حركة", "Motion"), about: both("أقسام متحركة", "Sections that move"),
    data: page("#1f6f54", [
      b("SqHeader", "header", header),
      b("MgHero", "hero", { title: both("عنوان متجرك", "Your headline"), text: shop.write, button: shop.title, pic: null }),
      b("MgMarquee", "moving", { ...newest(8), speed: 30, back: false }),
      b("MgBento", "tiles", { rows: [{ title: shop.write, wide: true }, { title: shop.write, wide: false }, { title: shop.write, wide: false }, { title: shop.write, wide: true }] }),
      b("SqDeals", "newest", { title: shop.newest, ...newest(8) }),
      b("SqFooter", "footer", footer),
    ]) },
  { id: "calm", page: "home", name: both("هادئ", "Calm"), about: both("قصة المتجر أولا، ثم المنتجات", "The story first, then the products"),
    data: page("#7a4a2b", [
      b("Header", "header", header),
      b("Columns", "story", { ratio: "equal", second: [b("Picture", "picture", { pic: null, fit: "cover", ratio: "square" })],
        first: [b("Heading", "title", { value: both("قصتنا", "Our story"), level: "h1" }), b("Words", "words", { value: shop.story }),
          b("Button", "button", { value: shop.title, kind: "full", to: { kind: "section", section: "newest" } })] }),
      b("Products", "newest", { title: shop.newest, ...newest(8), row: 4, price: true }),
      b("Footer", "footer", { text: "", links: [] }),
    ]) },
];
