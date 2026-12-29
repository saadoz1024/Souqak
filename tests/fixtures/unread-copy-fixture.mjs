// Expected copy is independent of the formatter under test.
export const unreadCases = [
  { total: 0, ar: "ليس لديك رسائل غير مقروءة", en: "You have 0 unread messages" },
  { total: 1, ar: "لديك رسالة واحدة غير مقروءة", en: "You have 1 unread message" },
  { total: 2, ar: "لديك رسالتان غير مقروءتين", en: "You have 2 unread messages" },
  { total: 3, ar: "لديك 3 رسائل غير مقروءة", en: "You have 3 unread messages" },
  { total: 10, ar: "لديك 10 رسائل غير مقروءة", en: "You have 10 unread messages" },
  { total: 11, ar: "لديك 11 رسالة غير مقروءة", en: "You have 11 unread messages" },
  { total: 99, ar: "لديك 99 رسالة غير مقروءة", en: "You have 99 unread messages" },
  { total: 100, ar: "لديك 100 رسالة غير مقروءة", en: "You have 100 unread messages" },
  { total: 102, ar: "لديك 102 رسالة غير مقروءة", en: "You have 102 unread messages" },
  { total: 103, ar: "لديك 103 رسائل غير مقروءة", en: "You have 103 unread messages" },
];

export const unreadRows = [
  {
    id: "synthetic-boxes",
    subject: { title: { en: "Sample boxes", ar: "صناديق تجريبية" } },
    counterparty: { kind: "business", name: { en: "Sample partner A", ar: "شريك تجريبي أ" } },
    favorite: false,
  },
  {
    id: "synthetic-fabrics",
    subject: { title: { en: "Sample fabrics", ar: "أقمشة تجريبية" } },
    counterparty: { kind: "business", name: { en: "Sample partner B", ar: "شريك تجريبي ب" } },
    favorite: true,
  },
];
