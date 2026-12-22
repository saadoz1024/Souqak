// S008 supplier chat, on the shared chat body. Role names instead of people; sample data only.
"use strict";
{
  const data = {
    title: ["الدردشات", "Chats"],
    sub: ["لديك 4 رسائل غير مقروءة", "You have 4 unread messages"],
    action: { text: ["إنشاء عرض سعر", "Create a quote"], icon: "square-plus", href: `../s003-s007/index.html?frame=s003&amp;lang=${Frame.lang}` },
    people: [
      { name: ["مندوب المشتريات", "Buying agent"], last: ["الطاولة التي تلقيتها بها خدش.", "The table I received has a scratch."], fav: 1 },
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
      { pic: "brand", items: [{ time: "10:32", text: ["السلام عليكم\nاحتاج عرض سعر للمنتجات التالية:\n\n• 200 قطعة من عطر Black Oud\n• 150 قطعة من عطر Amber Royal\nويفضل توضح لي:\n\n• السعر شامل الضريبة أو بدون\n• مدة صلاحية العرض\n• مدة التوصيل إلى الرياض", "Hello\nI need a quote for these products:\n\n• 200 pieces of Black Oud perfume\n• 150 pieces of Amber Royal perfume\nPlease tell me:\n\n• Whether the price includes tax\n• How long the quote is valid\n• Delivery time to Riyadh"] }] },
      { mine: 1, items: [{ time: "10:31", text: ["وعليكم السلام\nأهلًا وسهلًا بك، استلمت طلبك.", "Hello\nWelcome, I received your request."] }, { time: "10:32", text: ["سأراجع الكميات والأسعار وأرسل لك عرض سعر مفصل\nفي أقرب وقت إن شاء الله.", "I will check the quantities and prices and send you\na detailed quote soon."] }] },
      { pic: "brand", items: [{ time: "10:33", text: ["ممتاز، في انتظارك", "Great, waiting for it"] }] },
    ],
  };
  Frame.page({ menu: "supplier", current: "messages", height: 1185, title: { ar: "الدردشات", en: "Chats" }, body: Kit.chat(data) });
  // The drawn camera is squarer, with a small dot above the lens. Own plain drawing.
  document.querySelector(".at-camera .ic").innerHTML = '<path d="M6 6h1.2a1.2 1.2 0 0 0 1.1-.8l.8-2A1.8 1.8 0 0 1 10.8 2h2.4a1.8 1.8 0 0 1 1.7 1.2l.8 2a1.2 1.2 0 0 0 1.1.8H18a4 4 0 0 1 4 4v7.5a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V10a4 4 0 0 1 4-4z"/><circle cx="12" cy="13.5" r="3.5"/><path d="M12 5.8h.01"/>';
  Kit.wire();
  Kit.chatReady(data);
}
