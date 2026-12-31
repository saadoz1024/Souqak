import * as React from "react";

const copy = {
  ar: {
    title: "تم نشر المنتج بنجاح 🎉",
    description: "أصبح المنتج متاح الآن للعملاء ويمكنك إدارته أو مشاركته",
    view: "عرض المنتج",
    add: "إضافة منتج آخر",
    close: "إغلاق",
    notice: "معاينة محلية. الإجراءات غير متاحة.",
  },
  en: {
    title: "Product published successfully 🎉",
    description:
      "The product is now available to customers. You can manage or share it.",
    view: "View product",
    add: "Add another product",
    close: "Close",
    notice: "Offline preview. Actions are unavailable.",
  },
};

export function PublishSuccess({ locale }: { locale: keyof typeof copy }) {
  const text = copy[locale];
  return (
    <main className="publish-success" aria-labelledby="success-title">
      <div className="publish-success-close">
        <button
          type="button"
          disabled
          aria-label={text.close}
          aria-describedby="success-notice"
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>
      {/* Decorative CSS stand-in; the source illustration is not redistributed. */}
      <div className="publish-success-art" aria-hidden="true">
        <span />
      </div>
      <h1 id="success-title">{text.title}</h1>
      <p className="publish-success-description">{text.description}</p>
      <div className="publish-success-actions">
        <button type="button" disabled aria-describedby="success-notice">
          {text.view}
        </button>
        <button type="button" disabled aria-describedby="success-notice">
          {text.add}
        </button>
      </div>
      <p id="success-notice">{text.notice}</p>
    </main>
  );
}
