import { shopperPermits } from "../membership.ts";
import type { Person } from "./request.ts";

type Locale = "ar" | "en";
type HelpArticle = { title: string; body: string };
type HelpTopic = "orders" | "shipping" | "payment" | "returns";

const topicKeywords: Record<HelpTopic, Record<Locale, string>> = {
  orders: { en: "orders", ar: "الطلبات" },
  shipping: { en: "shipping and delivery", ar: "الشحن والتسليم التوصيل" },
  payment: { en: "payments and billing", ar: "الدفع والفوترة" },
  returns: { en: "returns and refunds", ar: "المرتجعات والاسترداد" },
};

const guides: Record<HelpTopic, Record<Locale, HelpArticle[]>> = {
  orders: {
    en: [
      { title: "Find an order", body: "Open My orders and select the order to see its status and items." },
      { title: "Cancel an order", body: "Open the order and check whether cancellation is available for the items. Check each seller’s items separately when you bought from more than one seller." },
    ],
    ar: [
      { title: "العثور على طلب", body: "افتح طلباتي واختر الطلب للاطلاع على حالته والمنتجات التي يتضمنها." },
      { title: "إلغاء طلب", body: "افتح الطلب وتحقق من إمكانية إلغاء المنتجات. إذا اشتريت من أكثر من بائع، فتحقق من منتجات كل بائع على حدة." },
    ],
  },
  shipping: {
    en: [
      { title: "Track a shipment", body: "Open your order and look for its shipment status and tracking number. If the seller shipped items separately, check each shipment." },
    ],
    ar: [
      { title: "تتبّع الشحنة", body: "افتح طلبك وابحث عن حالة الشحنة ورقم التتبّع. إذا أرسل البائع المنتجات على دفعات، فتحقق من كل شحنة." },
    ],
  },
  payment: {
    en: [
      { title: "Check a failed payment", body: "Check the order’s payment status before trying again. If your bank shows a charge, have the transaction reference ready when you contact your bank or support." },
    ],
    ar: [
      { title: "التحقق من دفعة فاشلة", body: "تحقق من حالة الدفع للطلب قبل المحاولة مجدداً. إذا ظهر خصم في حسابك، فجهّز مرجع العملية عند التواصل مع البنك أو الدعم." },
    ],
  },
  returns: {
    en: [
      { title: "Check whether you can return an item", body: "Find the item in your order and review its return eligibility and instructions. Keep the order reference so you can follow up on your request." },
    ],
    ar: [
      { title: "التحقق من إمكانية إرجاع منتج", body: "ابحث عن المنتج في طلبك وراجع شروط إرجاعه وتعليمات الإرجاع. احتفظ بمرجع الطلب لمتابعة طلب الإرجاع." },
    ],
  },
};

const queryLimit = 120;

export type OrderHelpResults = {
  query: string;
  selectedTopic: HelpTopic | null;
  topics: { id: HelpTopic; articles: HelpArticle[] }[];
};

function searchable(value: string, locale: Locale) {
  return value.normalize("NFKD").replace(/\p{M}|ـ/gu, "").toLocaleLowerCase(locale);
}

export function readOrderHelp(
  person: Pick<Person, "accountId"> | null,
  locale: Locale,
  input: { q?: string | string[]; topic?: string | string[] },
): OrderHelpResults | null {
  if (!person || !shopperPermits(person.accountId, "shopper.support.own")) return null;

  const query = typeof input.q === "string" ? input.q.trim() : "";
  const topic = input.topic;
  const selectedTopic = typeof topic === "string" && Object.hasOwn(guides, topic)
    ? topic as HelpTopic
    : null;
  if (query.length > queryLimit || Array.isArray(input.q) || (topic !== undefined && !selectedTopic)) {
    return { query: query.slice(0, queryLimit), selectedTopic, topics: [] };
  }

  const words = searchable(query, locale).split(/\s+/).filter(Boolean);
  const topics = (Object.entries(guides) as [HelpTopic, Record<Locale, HelpArticle[]>][])
    .filter(([id]) => !selectedTopic || selectedTopic === id)
    .flatMap(([id, translations]) => {
      const articles = translations[locale].filter(({ title, body }) => {
        const text = searchable(`${topicKeywords[id][locale]} ${title} ${body}`, locale);
        return words.every(word => text.includes(word));
      });
      return articles.length ? [{ id, articles }] : [];
    });
  return { query, selectedTopic, topics };
}
