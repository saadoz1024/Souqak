/* V036: vendor chat. Role names instead of people. */
(() => {
  "use strict";
  const K = window.Kit;
  const suppliers = `../v030-v032/index.html?frame=v030&amp;lang=${K.lang}`;
  const profile = `../v030-v032/index.html?frame=v031&amp;lang=${K.lang}`;
  const data = {
    crumbs: [{ text: ["الصفحة الرئيسية", "Home"] }, { text: ["الموردين", "Suppliers"], href: suppliers }, { text: ["المتجر الرسمي لأبل", "Apple official store"], href: profile }, { text: ["طلب عرض سعر", "Quote request"] }],
    title: ["الدردشات", "Chats"],
    sub: ["لديك 4 رسائل غير مقروءة", "You have 4 unread messages"],
    people: [
      { name: ["مندوب المورد", "Supplier agent"], last: ["الطاولة التي تلقيتها بها خدش.", "The table I received has a scratch."], fav: 1 },
      { name: ["مشترٍ جديد", "Junior buyer"], letter: "J", unread: 2, last: ["هل تم شحن أريكتي بعد؟", "Has my sofa shipped yet?"] },
      { name: ["مسؤولة المشتريات", "Purchasing officer"], unread: 1, last: ["هل يمكنني تغيير عنوان التسليم؟", "Can I change the delivery address?"], fav: 1 },
      { name: ["وكيل التصدير", "Export agent"], letter: "E", last: ["لون الكرسي يبدو مختلفًا عن الصورة.", "The chair colour looks different."] },
      { name: ["مدير المستودع", "Warehouse manager"], last: ["شكرًا لمساعدتك في الاستبدال!", "Thanks for helping with the exchange!"] },
      { name: ["عميلة المتجر", "Store customer"], unread: 4, last: ["هل يمكنني إلغاء طلبي؟ لا يزال قيد المعالجة.", "Can I cancel my order? It is still being processed."] },
      { name: ["عميل حديث", "New customer"], letter: "N", unread: 3, last: ["مرحبًا، أعتقد أن أحد البراغي مفقود.", "Hello, I think a screw is missing."] },
      { name: ["منسقة الطلبات", "Order coordinator"], last: ["هل تم شحن أريكتي بعد؟", "Has my sofa shipped yet?"], fav: 1 },
      { name: ["عميل سابق", "Past customer"], last: ["هل تم شحن أريكتي بعد؟", "Has my sofa shipped yet?"] },
    ],
    thread: [
      { mine: 1, pic: "brand", items: [{ time: "10:32", text: ["السلام عليكم\nاحتاج عرض سعر للمنتجات التالية:\n\n• 200 قطعة من عطر Black Oud\n• 150 قطعة من عطر Amber Royal\nويفضل توضح لي:\n\n• السعر شامل الضريبة أو بدون\n• مدة صلاحية العرض\n• مدة التوصيل إلى الرياض", "Hello\nI need a quote for these products:\n\n• 200 pieces of Black Oud perfume\n• 150 pieces of Amber Royal perfume\nPlease tell me:\n\n• Whether the price includes tax\n• How long the quote is valid\n• Delivery time to Riyadh"] }] },
      { items: [{ time: "10:31", text: ["وعليكم السلام\nأهلًا وسهلًا بك، استلمت طلبك.", "Hello\nWelcome, I received your request."] }, { time: "10:32", text: ["سأراجع الكميات والأسعار وأرسل لك عرض سعر مفصل\nفي أقرب وقت إن شاء الله.", "I will check the quantities and prices and send you a detailed quote soon."] }] },
      { mine: 1, pic: "brand", items: [{ time: "10:33", text: ["ممتاز، في انتظارك", "Great, waiting for it"] }] },
      { items: [{ typing: 1, text: ["جارٍ الكتابة ...", "Typing ..."] }] },
    ],
  };
  K.show({ title: data.title, height: 1221, current: 2, body: K.chat(data), ready: () => K.chatReady(data) });
})();
