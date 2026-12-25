// The four information pages: about, terms, privacy and returns. Their names are in storefront-pages.ts.
// The words were taken over from app/(shop)/policy-content.tsx on 25 December 2026. One sentence of the
// about page is left out, "Orders and payments are unavailable in this preview": people can order now.
import type { Locale } from "./catalog.ts";
import { storefrontPages, type StorefrontPage } from "./storefront-pages.ts";

/** Nobody has approved these texts as final yet, and the pages say so. Saad's yes turns this off. */
export const policyDraft = true;

/** `{returns}` inside a text is a link to that page, under its own name. */
export type PolicyText = { intro: string; sections: { title: string; text: string }[] };
export type PolicyPart = string | { page: StorefrontPage; name: string };

export const policyOrder: StorefrontPage[] = ["about", "terms", "privacy", "returns"];

/** A text in pieces: words, and links to the other pages. */
export function policyParts(text: string, lang: Locale): PolicyPart[] {
  return text.split(/\{(\w+)\}/).flatMap<PolicyPart>((piece, i) => {
    if (i % 2 === 0) return piece ? [piece] : [];
    if (!Object.hasOwn(storefrontPages, piece)) throw new Error(`No page for {${piece}}`);
    const page = piece as StorefrontPage;
    return [{ page, name: storefrontPages[page][lang] }];
  });
}

export const policyTexts: Record<StorefrontPage, Record<Locale, PolicyText>> = {
  about: {
    ar: {
      intro: "سوقك منصة إلكترونية تساعد المتسوّقين على اكتشاف المتاجر ومقارنة المنتجات.",
      sections: [
        {
          title: "التسوّق في سوقك",
          text: "تصفّح أوصاف المنتجات وأسعارها بالريال السعودي واحفظ ما يهمّك في سلّة التسوق. عند إتاحة الشراء، راجع معلومات البائع والتسليم والتكلفة الإجمالية قبل تأكيد طلبك.",
        },
        {
          title: "المساعدة بشأن الطلبات",
          text: "عند إتاحة الشراء، استخدم بيانات التواصل الواردة في تأكيد الطلب أو الفاتورة. توضّح {returns} كيفية طلب المعالجة.",
        },
      ],
    },
    en: {
      intro: "Souqak is an online platform for discovering stores and comparing products.",
      sections: [
        {
          title: "Shopping on Souqak",
          text: "Browse product descriptions and prices in Saudi riyals and keep items of interest in your basket. When purchasing is available, review seller details, delivery and the total price before you confirm an order.",
        },
        {
          title: "Help with an order",
          text: "When purchasing is available, use the contact details in your confirmation or invoice. The {returns} explains how to request a remedy.",
        },
      ],
    },
  },
  terms: {
    ar: {
      intro: "تنظّم هذه الشروط استخدام موقع سوقك والطلبات المقدّمة عبره عند إتاحة الشراء.",
      sections: [
        {
          title: "البائع",
          text: "تعرّف على البائع المسؤول عن البيع من صفحة المنتج وملخّص الطلب قبل الدفع. ويبيّن اسم البائع على الفاتورة الطرف الذي أجريت معه عملية الشراء.",
        },
        {
          title: "السعر والطلب",
          text: "تُعرض الأسعار بالريال السعودي. راجع بيانات المنتج والكمية والإجمالي، بما فيه الضرائب والرسوم وتكاليف الشحن المطبّقة، وموعد التسليم قبل تأكيد الطلب. احتفظ بتأكيد الطلب والفاتورة للرجوع إليهما.",
        },
        {
          title: "الدفع والتسليم",
          text: "تظهر طرق الدفع المتاحة وترتيبات التسليم عند إتمام الشراء. إذا توقّع البائع تأخيراً يؤثر في التسليم، فعليه إشعارك. تُعرض شروط أي ضمان سارٍ مع المنتج أو مستندات الطلب.",
        },
        {
          title: "حقوق المستهلك",
          text: "تنطبق الأنظمة السعودية ذات الصلة. راجع {returns} لمعرفة كيفية طلب المعالجة. وتظل حقوقك النظامية والضمانات السارية محفوظة.",
        },
      ],
    },
    en: {
      intro: "These terms govern use of Souqak and orders placed through it when purchasing is available.",
      sections: [
        {
          title: "Your seller",
          text: "Review the seller identified on the product and order summary before you pay. The invoice identifies the seller for your purchase.",
        },
        {
          title: "Prices and orders",
          text: "Prices are shown in Saudi riyals. Before confirming an order, review the product, quantity, total including applicable taxes, fees and shipping, and delivery date. Keep the confirmation and invoice for your records.",
        },
        {
          title: "Payment and delivery",
          text: "Available payment methods and delivery arrangements appear at checkout. The seller must notify you of expected delays that affect delivery. Any applicable warranty terms appear with the product or order documents.",
        },
        {
          title: "Consumer rights",
          text: "Applicable Saudi law applies. See the {returns} for how to request a remedy. Your statutory rights and any applicable warranties remain in effect.",
        },
      ],
    },
  },
  privacy: {
    ar: {
      intro: "توضح هذه السياسة كيفية التعامل مع البيانات الشخصية عند استخدام سوقك.",
      sections: [
        {
          title: "التصفّح والتخزين على جهازك",
          text: "يمكنك تصفّح المنتجات العامة دون تسجيل الدخول. يستخدم الموقع إعدادات في المتصفح لتذكّر اللغة والمفضّلات والسلة على الجهاز. يمكنك حذف بيانات الموقع من إعدادات متصفحك.",
        },
        {
          title: "البيانات والغرض من استخدامها",
          text: "عند تسجيل الدخول أو التواصل مع الدعم، تُستخدم بيانات الحساب والمعلومات التي تقدّمها لتوفير الخدمة والرد على طلبك. عند إتاحة الشراء، تُستخدم بيانات الاتصال والتسليم والطلب لتنفيذ عملية الشراء وإدارة المرتجعات. وقد يلزم استخدام بعض البيانات للوفاء بالالتزامات النظامية. وقد يتعذر إتمام الخدمة عند عدم تقديم البيانات اللازمة لها.",
        },
        {
          title: "مشاركة البيانات",
          text: "عند إتاحة الشراء، تُشارك البيانات اللازمة مع البائع ومقدّمي خدمات الاستضافة والتسليم والدفع بحسب دور كل منهم. وتُفصح البيانات للجهات المختصة متى أوجب النظام ذلك.",
        },
        {
          title: "الاحتفاظ وحقوقك",
          text: "تُحفظ البيانات للفترة اللازمة للغرض الذي جُمعت من أجله أو للمدة التي يفرضها النظام. ويجوز لك طلب الاطلاع عليها أو الحصول على نسخة أو تصحيحها أو إتلافها، وسحب موافقتك إذا كان استخدامها قائماً عليها، وفقاً للنظام. كما يمكنك تقديم شكوى إلى الجهة المختصة بحماية البيانات الشخصية.",
        },
      ],
    },
    en: {
      intro: "This policy explains how personal data is handled when you use Souqak.",
      sections: [
        {
          title: "Browsing and device storage",
          text: "You can browse public products without signing in. The site uses browser settings and storage to remember your language, saved items and basket on your device. You can clear site data in your browser settings.",
        },
        {
          title: "Data we use and why",
          text: "When you sign in or contact support, account information and the details you provide are used to operate the service and respond to your request. When purchasing is available, contact, delivery and order details are used to fulfill purchases and handle returns. Some information may be needed to meet legal obligations. Features that need particular details may be unavailable if you choose to withhold them.",
        },
        {
          title: "Who receives data",
          text: "When purchasing is available, necessary details are shared with the seller and the providers responsible for hosting, delivery and payment, according to their roles. Information is disclosed to authorities when the law requires it.",
        },
        {
          title: "Retention and your rights",
          text: "Personal data is kept for as long as needed for the purpose for which it was collected or as required by law. Subject to applicable law, you can request access, a copy, correction or deletion, and withdraw consent where processing relies on it. You can also complain to the competent data protection authority.",
        },
      ],
    },
  },
  returns: {
    ar: {
      intro: "راجع هذه السياسة إذا أردت إرجاع منتج أو إلغاء طلب أو استرداد مبلغ دفعته.",
      sections: [
        {
          title: "المنتجات غير المستخدمة",
          text: "يمكن للمستهلك طلب فسخ عقد شراء منتج مؤهل خلال سبعة أيام من تسلّمه إذا لم يستخدمه أو ينتفع به، مع مراعاة الاستثناءات النظامية. قد يتحمل المستهلك تكاليف الإرجاع المترتبة على الفسخ ما لم يُتفق على خلاف ذلك.",
        },
        {
          title: "المنتجات المخصّصة أو المعيبة",
          text: "قد يُستثنى المنتج المصنّع بناءً على طلبك من الإرجاع بسبب العدول عن الشراء. إذا كان المنتج معيباً أو مختلفاً عما اتُفق عليه، فاطلب المعالجة وفقاً لحقوقك النظامية والضمان الساري.",
        },
        {
          title: "تأخر التسليم",
          text: "إذا تأخر التسليم لأكثر من المهلة التي يحددها النظام أو الموعد المتفق عليه، فقد يحق لك إلغاء الطلب واسترداد المبالغ التي دفعتها وفقاً للأنظمة السارية.",
        },
        {
          title: "طلب الإرجاع والاسترداد",
          text: "عند إتاحة الشراء، ابدأ من وسيلة التواصل الخاصة بالبائع والمبيّنة في تأكيد الطلب أو الفاتورة. أرسل رقم الطلب والمنتج وسبب طلب المعالجة، واحتفظ بإثبات الإرسال. تُعاد المبالغ الموافق على ردّها عبر وسيلة الدفع الأصلية حيثما أمكن، وفقاً للنظام وإجراءات وسيلة الدفع.",
        },
      ],
    },
    en: {
      intro: "Use this policy if you need to return an item, cancel an order or request a refund.",
      sections: [
        {
          title: "Unused products",
          text: "Consumers may cancel an eligible purchase within seven days after receiving the item if it has remained unused and they have not benefited from it. Statutory exceptions apply. The consumer may bear return costs arising from cancellation unless otherwise agreed.",
        },
        {
          title: "Made-to-order and defective items",
          text: "Products made to your specifications may be excluded from change-of-mind returns. If an item is defective or differs from what was agreed, request a remedy under your statutory rights and applicable warranty.",
        },
        {
          title: "Late delivery",
          text: "If delivery is delayed beyond the statutory period or the agreed date, you may be entitled to cancel and recover amounts paid, subject to applicable law.",
        },
        {
          title: "Request a return or refund",
          text: "When purchasing is available, start with the seller contact shown in your order confirmation or invoice. Include the order number, the item and the reason for your request, and keep proof of sending it. Approved refunds go back through the original payment method where available, subject to applicable law and payment processing.",
        },
      ],
    },
  },
};
