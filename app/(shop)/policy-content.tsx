import type { StorefrontPage } from "../../lib/storefront-pages";
import type { Locale } from "../../lib/catalog";
import type { ReactNode } from "react";

export const policyContent: Record<
  StorefrontPage,
  Record<Locale, ReactNode>
> = {
  terms: {
    ar: (
      <>
        <p>
          تنظّم هذه الشروط استخدام موقع سوقك والطلبات المقدّمة عبره عند إتاحة
          الشراء.
        </p>
        <section>
          <h2>البائع</h2>
          <p>
            تعرّف على البائع المسؤول عن البيع من صفحة المنتج وملخّص الطلب قبل
            الدفع. ويبيّن اسم البائع على الفاتورة الطرف الذي أجريت معه عملية
            الشراء.
          </p>
        </section>
        <section>
          <h2>السعر والطلب</h2>
          <p>
            تُعرض الأسعار بالريال السعودي. راجع بيانات المنتج والكمية والإجمالي،
            بما فيه الضرائب والرسوم وتكاليف الشحن المطبّقة، وموعد التسليم قبل
            تأكيد الطلب. احتفظ بتأكيد الطلب والفاتورة للرجوع إليهما.
          </p>
        </section>
        <section>
          <h2>الدفع والتسليم</h2>
          <p>
            تظهر طرق الدفع المتاحة وترتيبات التسليم عند إتمام الشراء. إذا توقّع
            البائع تأخيراً يؤثر في التسليم، فعليه إشعارك. تُعرض شروط أي ضمان سارٍ
            مع المنتج أو مستندات الطلب.
          </p>
        </section>
        <section>
          <h2>حقوق المستهلك</h2>
          <p>
            تنطبق الأنظمة السعودية ذات الصلة. راجع{" "}
            <a href="/returns">سياسة الإرجاع والاسترداد</a> لمعرفة كيفية طلب
            المعالجة. وتظل حقوقك النظامية والضمانات السارية محفوظة.
          </p>
        </section>
      </>
    ),
    en: (
      <>
        <p>
          These terms govern use of Souqak and orders placed through it when
          purchasing is available.
        </p>
        <section>
          <h2>Your seller</h2>
          <p>
            Review the seller identified on the product and order summary before
            you pay. The invoice identifies the seller for your purchase.
          </p>
        </section>
        <section>
          <h2>Prices and orders</h2>
          <p>
            Prices are shown in Saudi riyals. Before confirming an order, review
            the product, quantity, total including applicable taxes, fees and
            shipping, and delivery date. Keep the confirmation and invoice for
            your records.
          </p>
        </section>
        <section>
          <h2>Payment and delivery</h2>
          <p>
            Available payment methods and delivery arrangements appear at
            checkout. The seller must notify you of expected delays that affect
            delivery. Any applicable warranty terms appear with the product or
            order documents.
          </p>
        </section>
        <section>
          <h2>Consumer rights</h2>
          <p>
            Applicable Saudi law applies. See the{" "}
            <a href="/returns">Returns and Refunds Policy</a> for how to request
            a remedy. Your statutory rights and any applicable warranties remain
            in effect.
          </p>
        </section>
      </>
    ),
  },
  privacy: {
    ar: (
      <>
        <p>
          توضح هذه السياسة كيفية التعامل مع البيانات الشخصية عند استخدام سوقك.
        </p>
        <section>
          <h2>التصفّح والتخزين على جهازك</h2>
          <p>
            يمكنك تصفّح المنتجات العامة دون تسجيل الدخول. يستخدم الموقع إعدادات
            في المتصفح لتذكّر اللغة والمفضّلات والسلة على الجهاز. يمكنك حذف بيانات
            الموقع من إعدادات متصفحك.
          </p>
        </section>
        <section>
          <h2>البيانات والغرض من استخدامها</h2>
          <p>
            عند تسجيل الدخول أو التواصل مع الدعم، تُستخدم بيانات الحساب
            والمعلومات التي تقدّمها لتوفير الخدمة والرد على طلبك. عند إتاحة
            الشراء، تُستخدم بيانات الاتصال والتسليم والطلب لتنفيذ عملية الشراء
            وإدارة المرتجعات. وقد يلزم استخدام بعض البيانات للوفاء بالالتزامات
            النظامية. وقد يتعذر إتمام الخدمة عند عدم تقديم البيانات اللازمة لها.
          </p>
        </section>
        <section>
          <h2>مشاركة البيانات</h2>
          <p>
            عند إتاحة الشراء، تُشارك البيانات اللازمة مع البائع ومقدّمي خدمات
            الاستضافة والتسليم والدفع بحسب دور كل منهم. وتُفصح البيانات للجهات
            المختصة متى أوجب النظام ذلك.
          </p>
        </section>
        <section>
          <h2>الاحتفاظ وحقوقك</h2>
          <p>
            تُحفظ البيانات للفترة اللازمة للغرض الذي جُمعت من أجله أو للمدة التي
            يفرضها النظام. ويجوز لك طلب الاطلاع عليها أو الحصول على نسخة أو
            تصحيحها أو إتلافها، وسحب موافقتك إذا كان استخدامها قائماً عليها، وفقاً
            للنظام. كما يمكنك تقديم شكوى إلى الجهة المختصة بحماية البيانات
            الشخصية.
          </p>
        </section>
      </>
    ),
    en: (
      <>
        <p>
          This policy explains how personal data is handled when you use Souqak.
        </p>
        <section>
          <h2>Browsing and device storage</h2>
          <p>
            You can browse public products without signing in. The site uses
            browser settings and storage to remember your language, saved items
            and basket on your device. You can clear site data in your browser
            settings.
          </p>
        </section>
        <section>
          <h2>Data we use and why</h2>
          <p>
            When you sign in or contact support, account information and the
            details you provide are used to operate the service and respond to
            your request. When purchasing is available, contact, delivery and
            order details are used to fulfill purchases and handle returns. Some
            information may be needed to meet legal obligations. Features that
            need particular details may be unavailable if you choose to withhold
            them.
          </p>
        </section>
        <section>
          <h2>Who receives data</h2>
          <p>
            When purchasing is available, necessary details are shared with the
            seller and the providers responsible for hosting, delivery and
            payment, according to their roles. Information is disclosed to
            authorities when the law requires it.
          </p>
        </section>
        <section>
          <h2>Retention and your rights</h2>
          <p>
            Personal data is kept for as long as needed for the purpose for
            which it was collected or as required by law. Subject to applicable
            law, you can request access, a copy, correction or deletion, and
            withdraw consent where processing relies on it. You can also
            complain to the competent data protection authority.
          </p>
        </section>
      </>
    ),
  },
  returns: {
    ar: (
      <>
        <p>
          راجع هذه السياسة إذا أردت إرجاع منتج أو إلغاء طلب أو استرداد مبلغ
          دفعته.
        </p>
        <section>
          <h2>المنتجات غير المستخدمة</h2>
          <p>
            يمكن للمستهلك طلب فسخ عقد شراء منتج مؤهل خلال سبعة أيام من تسلّمه إذا
            لم يستخدمه أو ينتفع به، مع مراعاة الاستثناءات النظامية. قد يتحمل
            المستهلك تكاليف الإرجاع المترتبة على الفسخ ما لم يُتفق على خلاف ذلك.
          </p>
        </section>
        <section>
          <h2>المنتجات المخصّصة أو المعيبة</h2>
          <p>
            قد يُستثنى المنتج المصنّع بناءً على طلبك من الإرجاع بسبب العدول عن
            الشراء. إذا كان المنتج معيباً أو مختلفاً عما اتُفق عليه، فاطلب المعالجة
            وفقاً لحقوقك النظامية والضمان الساري.
          </p>
        </section>
        <section>
          <h2>تأخر التسليم</h2>
          <p>
            إذا تأخر التسليم لأكثر من المهلة التي يحددها النظام أو الموعد المتفق
            عليه، فقد يحق لك إلغاء الطلب واسترداد المبالغ التي دفعتها وفقاً
            للأنظمة السارية.
          </p>
        </section>
        <section>
          <h2>طلب الإرجاع والاسترداد</h2>
          <p>
            عند إتاحة الشراء، ابدأ من وسيلة التواصل الخاصة بالبائع والمبيّنة في
            تأكيد الطلب أو الفاتورة. أرسل رقم الطلب والمنتج وسبب طلب المعالجة،
            واحتفظ بإثبات الإرسال. تُعاد المبالغ الموافق على ردّها عبر وسيلة الدفع
            الأصلية حيثما أمكن، وفقاً للنظام وإجراءات وسيلة الدفع.
          </p>
        </section>
      </>
    ),
    en: (
      <>
        <p>
          Use this policy if you need to return an item, cancel an order or
          request a refund.
        </p>
        <section>
          <h2>Unused products</h2>
          <p>
            Consumers may cancel an eligible purchase within seven days after
            receiving the item if it has remained unused and they have not
            benefited from it. Statutory exceptions apply. The consumer may bear
            return costs arising from cancellation unless otherwise agreed.
          </p>
        </section>
        <section>
          <h2>Made-to-order and defective items</h2>
          <p>
            Products made to your specifications may be excluded from
            change-of-mind returns. If an item is defective or differs from what
            was agreed, request a remedy under your statutory rights and
            applicable warranty.
          </p>
        </section>
        <section>
          <h2>Late delivery</h2>
          <p>
            If delivery is delayed beyond the statutory period or the agreed
            date, you may be entitled to cancel and recover amounts paid,
            subject to applicable law.
          </p>
        </section>
        <section>
          <h2>Request a return or refund</h2>
          <p>
            When purchasing is available, start with the seller contact shown in
            your order confirmation or invoice. Include the order number, the
            item and the reason for your request, and keep proof of sending it.
            Approved refunds go back through the original payment method where
            available, subject to applicable law and payment processing.
          </p>
        </section>
      </>
    ),
  },
  about: {
    ar: (
      <>
        <p>
          سوقك منصة إلكترونية تساعد المتسوّقين على اكتشاف المتاجر ومقارنة
          المنتجات.
        </p>
        <section>
          <h2>التسوّق في سوقك</h2>
          <p>
            تصفّح أوصاف المنتجات وأسعارها بالريال السعودي واحفظ ما يهمّك في سلّة
            التسوق. عند إتاحة الشراء، راجع معلومات البائع والتسليم والتكلفة
            الإجمالية قبل تأكيد طلبك.
          </p>
        </section>
        <section>
          <h2>المساعدة بشأن الطلبات</h2>
          <p>
            الطلبات والدفع غير متاحين في النسخة التجريبية. عند إتاحة الشراء،
            استخدم بيانات التواصل الواردة في تأكيد الطلب أو الفاتورة. توضّح{" "}
            <a href="/returns">سياسة الإرجاع والاسترداد</a> كيفية طلب المعالجة.
          </p>
        </section>
      </>
    ),
    en: (
      <>
        <p>
          Souqak is an online platform for discovering stores and comparing
          products.
        </p>
        <section>
          <h2>Shopping on Souqak</h2>
          <p>
            Browse product descriptions and prices in Saudi riyals and keep
            items of interest in your basket. When purchasing is available,
            review seller details, delivery and the total price before you
            confirm an order.
          </p>
        </section>
        <section>
          <h2>Help with an order</h2>
          <p>
            Orders and payments are unavailable in this preview. When purchasing
            is available, use the contact details in your confirmation or
            invoice. The <a href="/returns">Returns and Refunds Policy</a>{" "}
            explains how to request a remedy.
          </p>
        </section>
      </>
    ),
  },
};
