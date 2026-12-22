// Gives the demo believable invented names where the gallery says "Sample trader 1". The gallery itself is never changed.
// Used by build.mjs on every page, page script and route file, so that a rule still finds the name it looks for.
// text: the whole file. name: its path in the gallery, or "routes/<file>".
//
// The list is words.json: old words and new words, Arabic and English.
// "all" is for every file. "places" is for files whose path starts with one of "in", and wins over "all".
// "names" are rows of [Arabic, English]. {{people.ar}} in a new word becomes the Arabic column as code, {{people}} all rows.
import { readFileSync } from "node:fs";

export const list = JSON.parse(readFileSync(new URL("./words.json", import.meta.url), "utf8"));

const fill = (text) =>
  text.replace(/\{\{(\w+)(?:\.(ar|en))?\}\}/g, (_, key, lang) =>
    JSON.stringify(lang ? list.names[key].map((row) => row[lang === "ar" ? 0 : 1]) : list.names[key]));

// The old and new words of one file.
export const wordsOf = (name) =>
  Object.assign({}, list.all, ...list.places.filter((place) => place.in.some((start) => name.startsWith(start))).map((place) => place.words));

// One pass with the longest words first, so that "Sample city 1" never wins over a longer phrase and a new name is never replaced again.
export const words = (text, name) => {
  const own = wordsOf(name);
  const old = Object.keys(own).filter((word) => text.includes(word)).toSorted((a, b) => b.length - a.length);
  if (!old.length) return text;
  const pattern = new RegExp(old.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
  return text.replace(pattern, (word) => fill(own[word]));
};
