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
];
const plain = (text) => text.replace(/[\u064B-\u0652\u0640]/g, "").replace(/\s+/g, " ").trim();

export const forReviewers = (text) => WORDS.test(plain(text)) && !FINE.some((item) => item.test(plain(text)));

/** Every text that shows on a page. Runs in the browser. */
export const shownTexts = () => {
  const found = new Set();
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const element = texts.currentNode.parentElement;
    if (!texts.currentNode.data.trim() || element.matches("script,style,noscript,option")) continue;
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const box = element.getBoundingClientRect();
    if (box.width > 2 && box.height > 2 && box.right > 0 && box.bottom + scrollY > 0) found.add(element.textContent.slice(0, 300));
  }
  return [...found];
};
