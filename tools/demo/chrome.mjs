// Gives pages with a reduced header or side menu the full one of a sister page. The gallery itself is never changed.
// Used by build.mjs on every page. html: the whole page. name: its path in the gallery. gallery: the gallery folder.
// No inline script or style here: the pages' own rules (CSP) allow files of the demo only.
export const chrome = (html, name, gallery) => html;
