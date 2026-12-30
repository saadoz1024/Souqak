// How the words of a manufacturing request are measured, for its page and its server alike. The database counts the same way.

/** In characters, not in halves of them: an emoji is one. */
export const lengthOf = (text: string) => [...text].length;

/** Whether something of a name can be read. A direction mark alone looks like an empty box, so it is one. */
export const readable = (text: string) => /[\p{L}\p{N}\p{P}\p{S}]/u.test(text);
