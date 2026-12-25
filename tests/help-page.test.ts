// The help pages (W051), drawn on the server without Next in both languages, and what they read from an address.
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { helpIcon, helpWords, longestSearch, type HelpArticle, type HelpContact, type HelpTopic } from "../lib/help.ts";
import { component } from "./fixtures/draw.ts";

const { HelpPage, HelpTopicPage } = await component("store/help");
const languages = ["ar", "en"] as const;
const both = (name: string) => ({ ar: `${name} ع`, en: `${name} E` });
const topics: HelpTopic[] = [
  { id: "delivery", icon: "truck", title: both("Delivery"), text: both("Where is it") },
  { id: "money", icon: "nobody-drew-this", title: both("Money"), text: null },
];
const contacts: HelpContact[] = [
  { slot: "help-email", contact: "help@example.test", title: both("Write"), hours: null },
  { slot: "help-phone", contact: "+966 11 000 0000", title: both("Call"), hours: both("Sunday to Thursday") },
];
const answer = (n: number): HelpArticle => ({ id: `a-${n}`, topicId: "delivery", title: both(`Question ${n}`), body: both(`Line 1\nLine <b>${n}</b>`) });
const header = { products: null, categories: [], visitor: "out", owner: null, first: null, here: "/help" };
const draw = (props: object, view = HelpPage) => {
  const html = renderToStaticMarkup(createElement(view, { lang: "en", header, help: { topics, contacts }, ...props })) as string;
  assert.doesNotMatch(html, /MISSING-|undefined|\[object/);
  assert.equal(html.split("<h1>").length, 2);
  return html.slice(html.indexOf("<main"), html.indexOf("</main>"));
};

for (const lang of languages) test(`help in ${lang}: contacts, search field and topics`, () => {
  const html = draw({ lang });
  for (const { id, title } of topics) assert.ok(html.includes(`href="/help/${id}"`) && html.includes(title[lang]), id);
  assert.match(html, /href="mailto:help@example\.test"/);
  assert.match(html, /href="tel:\+966110000000"/);
  assert.ok(html.includes(contacts[1].hours![lang]));
  assert.match(html, /<form[^>]* role="search"[^>]* action="\/help"/);
  // Nothing that the drawing only promises: no answer within 24 hours, no opening hours of its own.
  assert.doesNotMatch(html, /24 hours|24 ساعة|GMT|غرينتش/);
});

test("nothing published, and nothing read, are two different sentences", () => {
  const none = draw({ help: { topics: [], contacts: [] } });
  assert.match(none, /No help topics are published yet/);
  assert.match(none, /not published a way to contact us/);
  assert.doesNotMatch(none, /role="alert"/);
  const failed = draw({ help: null });
  assert.match(failed, /role="alert">The help topics cannot be loaded/);
  assert.match(failed, /Try again/);
  assert.doesNotMatch(failed, /published/);
});

test("a search shows its words, what it found and the topic of each answer", () => {
  const html = draw({ searched: { words: "<late>", answers: [answer(1), answer(2)] } });
  assert.ok(html.includes("«&lt;late&gt;»") && html.includes('value="&lt;late&gt;"'));
  assert.ok(html.includes("Question 1 E") && html.includes("Line &lt;b&gt;2&lt;/b&gt;"));
  assert.match(html, /More in Delivery E/);
  assert.doesNotMatch(html, /<details[^>]* open/);
  assert.match(draw({ searched: { words: "x", answers: [answer(1)] } }), /<details[^>]* open/);
  assert.match(draw({ searched: { words: "x", answers: [] } }), /No answer has these words/);
  assert.match(draw({ searched: { words: "x", answers: null } }), /role="alert">The search does not work/);
});

test("fifty answers are said to be the first fifty", () => {
  const many = (n: number) => draw({ searched: { words: "x", answers: Array.from({ length: n }, (_, i) => answer(i)) } });
  assert.match(many(50), /the first 50 answers/);
  assert.doesNotMatch(many(49), /the first/);
});

test("one topic: its answers, none yet, or not read", () => {
  const html = draw({ topic: topics[0], answers: [answer(1), answer(2)] }, HelpTopicPage);
  assert.ok(html.includes("<h1>Delivery E</h1>") && html.includes("Where is it E") && html.includes("Question 2 E"));
  assert.doesNotMatch(html, /More in/);
  assert.match(draw({ topic: topics[1], answers: [] }, HelpTopicPage), /No answers are published in this topic yet/);
  assert.match(draw({ topic: topics[1], answers: null }, HelpTopicPage), /role="alert">The answers cannot be loaded/);
});

test("a topic that is not there is said, with the topics that are", () => {
  const html = draw({ missing: true });
  assert.match(html, /role="alert">This topic does not exist/);
  assert.match(html, /href="\/help\/delivery"/);
});

test("the words of a search are trimmed, one of them, and never longer than the server takes", () => {
  assert.equal(helpWords(undefined), "");
  assert.equal(helpWords("  \n "), "");
  assert.equal(helpWords(["  my   order ", "other"]), "my order");
  assert.equal(helpWords("ا".repeat(300)).length, longestSearch);
});

test("the icon of a topic by its name, a question mark for one that nobody drew", () => {
  const names = { truck: "truck", "shipping-and-delivery": "truck", orders: "box", "user-account": "person",
    "technical-support": "tools", returns: "return", "order-returns": "return", "payment-billing": "card", sparkles: "question" };
  for (const [name, icon] of Object.entries(names)) assert.equal(helpIcon(name), icon, name);
});
