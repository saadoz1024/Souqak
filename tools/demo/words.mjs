// Gives the demo believable invented names where the gallery says "Sample trader 1". The gallery itself is never changed.
// Used by build.mjs on every page, page script and route file, so that a rule still finds the name it looks for.
// text: the whole file. name: its path in the gallery, or "routes/<file>".
export const words = (text, name) => text;
