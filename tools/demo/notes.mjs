// Finds a note for the design's reviewers that still shows in the demo. flow.js hides them with its own, narrower patterns
// (NOTES); this list is wider and kept apart on purpose, so that walk.mjs and demo.test.mjs notice what those patterns miss.
const WORDS = new RegExp([
  "معاينة|للمعاينة|(نموذج|نسخة|هذه) ال?مراجعة|غير (متاح|مفعل)|معطلة?:|وهمي|خيالي|اصطناعي|دون اتصال|بلا خادم|عرض المقارنة|تبديل العرض|يعتمد تصميم",
  "previews?\\b|unavailable|not available|not (designed|accepted|approved)|\\b(are|is) off:|fictional|made-up|synthetic|fixture|offline",
  "comparison view|review (preview|demo|copy|sample)|(in|local) (this )?review\\b|reviewers?\\b|\\b[WVSFI]0\\d\\d\\b",
].join("|"), "i");

// Words of the design or the shop itself.
const FINE = [
  /^(product|site) preview$|^معاينة (المنتج|الموقع)$/i,
  // V046: the button under each theme, with the theme's name for a screen reader.
  /^(preview|معاينة)( \S+){0,4}$/i,
  /^FaceTime (is not available in all countries|غير متاح في جميع البلدان)/,
  /^offline store$/i,
  /^A fictional watch with a simple dial/,
  /^in review$|\bin review( \d+)?$/i,
  // V037: a carrier that is switched off.
  /^غير مفعل$/,
  // Head's order: said once on the dashboard that opens instead of steps that are not drawn (routes/a-entry.js).
  /^The registration steps for (a supplier|a factory|an investor) are not designed yet, so the dashboard opens at once\.$/,
  // The same order: the list behind the own picture (routes/business.js).
  /^The account page of (a supplier|a factory|an investor) is not designed yet\.$/,
];
// The demo's own words about itself, which belong in the guide and on the start pages only.
const OWN = /بيانات تجريبية|عرض تجريبي|لا يرسل أي شيء|\((مثال|تجريبية?|sample|example)\)|sample (data|details)\b|\b(this|the) demo\b|^demo[:.] |^demo with|nothing is sent/i;
const plain = (text) => text.replace(/[\u064B-\u0652\u0640]/g, "").replace(/\s+/g, " ").trim();

export const forReviewers = (text) => WORDS.test(plain(text)) && !FINE.some((item) => item.test(plain(text)));

/** What the demo says about itself when a page opens. An answer to a click may say it. */
export const aboutDemo = (text) => OWN.test(plain(text));

// Words that only say "this is made up" inside a sentence that stays. build.mjs takes them out of pages, scripts and route
// files alike, so that a rule still finds its label.
export const TAGGED = [
  ["عرض جميع النتائج التجريبية", "عرض جميع النتائج"], ["Showing all sample results", "Showing all results"],
  ["شراكة تجريبية", "شراكة"], ["a sample partnership", "a partnership"],
  ["مثال: التحويل خلال 2 - 4 أيام عمل", "سيتم تحويل المبلغ خلال 1 - 3 أيام عمل"],
  ["Example: transfer within 2 - 4 business days", "The amount is transferred within 1 - 3 business days"],
  // S006: the page's own sentence again.
  ["حُفظ العرض في قائمة عروضك التجريبية. لم يُرسل أي شيء إلى تاجر حقيقي.", "تم إرسال العرض للتاجر وسيقوم بمراجعته والرد عليك قريباً"],
  ["هذا تأكيد تجريبي. لم يُرسل أي شيء.", "تم إرسال العرض للتاجر وسيقوم بمراجعته والرد عليك قريباً"],
  ["The quote is saved in your sample quotes list. Nothing was sent to a real trader.", "The quote was sent to the trader, who will review it and reply soon"],
  ["This is a sample confirmation. Nothing was sent.", "The quote was sent to the trader, who will review it and reply soon"],
];
export const withoutTags = (text) =>
  TAGGED.reduce((all, [before, after]) => all.replaceAll(before, after), text).replace(/ \((مثال|تجريبية?|sample|example)\)(?=["'`<])/g, "");

/** Every text that shows on a page. Runs in the browser. */
export const shownTexts = () => {
  const found = new Set();
  const shown = (element) => {
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const box = element.getBoundingClientRect();
    return box.width > 2 && box.height > 2 && box.right > 0 && box.bottom + scrollY > 0;
  };
  /* Without the parts that only a screen reader gets. */
  const words = (element) => [...element.childNodes].map((node) =>
    node.nodeType === Node.TEXT_NODE ? node.data : node.nodeType === Node.ELEMENT_NODE && shown(node) ? words(node) : "").join("");
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const element = texts.currentNode.parentElement;
    if (!texts.currentNode.data.trim() || element.matches("script,style,noscript,option")) continue;
    if (shown(element)) found.add(words(element).slice(0, 300));
  }
  return [...found];
};
