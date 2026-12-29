// The one list of what a vendor's website is made of. The editor draws its forms from it and the
// server refuses everything that is not in it (lib/site-check.ts). No server parts in here.
//
// A page is saved as Puck JSON: { root: { props }, content: [{ type, props }] }, with blocks nested in slots.
// Published versions never change, so an old page keeps the names it was made with:
//   - adding a block, a field or a choice is safe;
//   - taking one away or renaming it needs a migration of the saved pages.
// "product" and "file" are the names the database looks for (site_ids in 2026-12-27-site-pages.sql).
// Use them only for the id of a product and the id of a shared file.

export const sitePages = ["home"] as const;
/** More names the database already keeps room for: product, category and basket. */
export type SitePageName = (typeof sitePages)[number];

export const limits = {
  /** The page as JSON, in bytes. */
  bytes: 200_000,
  blocks: 200,
  /** Blocks inside blocks: 1 is a block that stands on the page itself. */
  depth: 6,
  /** Different products and different pictures on one page. */
  products: 75,
  files: 100,
} as const;

export type Field =
  /** One line. A string, or { ar, en } when the two languages differ. `lines` allows several lines. */
  | { kind: "text"; max: number; lines?: true }
  | { kind: "number"; min: number; max: number; whole?: true }
  | { kind: "choice"; of: readonly string[] }
  /** `on`: a missing value means yes. Without it, a missing value means no. */
  | { kind: "yes"; on?: true }
  /** #rrggbb */
  | { kind: "colour" }
  /** A moment in UTC, such as 2026-12-31T21:00:00.000Z. */
  | { kind: "moment" }
  /** { file: id } of a store picture, or null. */
  | { kind: "picture" }
  /** Where a click leads: see `targets`. Never a free address. Null leads nowhere. */
  | { kind: "link" }
  /** [{ product: id }], never a name or price. */
  | { kind: "products"; max: number }
  | { kind: "list"; max: number; of: Record<string, Field> }
  /** Other blocks. */
  | { kind: "slot" };
export type Fields = Record<string, Field>;

const text = (max: number): Field => ({ kind: "text", max });
const words = (max: number): Field => ({ kind: "text", max, lines: true });
const number = (min: number, max: number): Field => ({ kind: "number", min, max });
const whole = (min: number, max: number): Field => ({ kind: "number", min, max, whole: true });
const choice = (...of: string[]): Field => ({ kind: "choice", of });
const list = (max: number, of: Fields): Field => ({ kind: "list", max, of });
const yes: Field = { kind: "yes" };
const colour: Field = { kind: "colour" };
const picture: Field = { kind: "picture" };
const link: Field = { kind: "link" };
const slot: Field = { kind: "slot" };

/** What a link may lead to, and the field that says which one. */
export const targets = {
  home: null, basket: null, branches: null,
  product: "product", category: "category", policy: "policy",
  /** The id of a block on the same page. */
  section: "section",
  /** The store's own phone number, WhatsApp number or e-mail address, read from its store page when the page is shown. */
  contact: "contact",
} as const;
export const contacts = ["phone", "whatsapp", "email"] as const;
export const policies = ["returns", "shipping", "privacy"] as const;

/** The same design options for every block, once for all devices (`all`) and once more for phones
 * (`phone`). Names, numbers and colours only: the page turns them into CSS. */
export const look: Fields = {
  width: number(80, 1600), minh: number(0, 900),
  pt: number(0, 200), pb: number(0, 200), ps: number(0, 200), pe: number(0, 200),
  mt: number(-120, 200), mb: number(-120, 200),
  cols: whole(1, 6), gap: number(0, 100), ai: choice("start", "center", "end", "stretch"),
  self: choice("start", "center", "end"), order: whole(-5, 5), sticky: yes,
  font: choice("readex-pro", "alexandria", "inter", "inter-tight"),
  fs: number(10, 120), fw: number(200, 700), lh: number(0.9, 2.6), ta: choice("start", "center", "end"), col: colour,
  bg: colour, bg2: colour, ang: number(0, 360), op: number(0, 1),
  bw: number(0, 20), bs: choice("solid", "dashed", "dotted"), bc: colour, r: number(0, 200), sh: number(0, 60),
  rot: number(-180, 180), sc: number(0.5, 2), hov: choice("none", "lift", "grow", "fade"),
  ent: choice("none", "fade", "rise", "zoom"), hide: yes,
};

/** For the whole page. The store's name and logo come from the store itself, never from here. */
export const root: Fields = {
  accent: colour,
  fontAr: choice("alexandria", "readex-pro"),
  fontEn: choice("inter", "inter-tight", "readex-pro"),
};

const links = list(12, { title: text(60), to: link });
/** `newest` shows the store's newest published products, `chosen` the ones in `products`. */
const products = { pick: choice("newest", "chosen"), products: { kind: "products", max: 24 } as Field, count: whole(1, 24) };
const banner = { title: text(120), accent: text(120), text: words(600), button: text(40), to: link, pic: picture,
  tone: choice("dark", "purple", "soft", "sand") };
const head = { links, search: yes, basket: yes, follow: yes, chat: yes, branches: yes, share: yes };

/** Besides its own fields every block has `id` and `look`. */
export const blocks = {
  SqHeader: { ...head, hint: text(60) },
  SqBanner: banner,
  SqCats: { title: text(120), rows: list(12, { title: text(60), pic: picture, to: link }) },
  SqTwo: { rows: list(2, banner) },
  SqDeals: { title: text(120), ...products, endsAt: { kind: "moment" } },
  SqTiles: { rows: list(4, banner) },
  SqFooter: { cols: list(6, { title: text(60), text: words(600), links }), note: text(200) },
  MgHero: { title: text(120), accent: text(120), text: words(600), button: text(40), to: link, pic: picture },
  MgBento: { rows: list(12, { title: text(120), text: text(200), pic: picture, wide: yes, to: link }) },
  MgMarquee: { ...products, speed: whole(8, 90), back: yes },
  MgNumbers: { rows: list(8, { value: number(0, 1e9), title: text(60) }) },
  Bar: { text: text(200), to: link },
  Header: head,
  Footer: { text: words(600), links },
  Box: { items: slot },
  Columns: { first: slot, second: slot, ratio: choice("equal", "wide-first", "narrow-first") },
  Free: { pieces: list(24, { kind: choice("text", "pic"), text: text(200), pic: picture,
    x: number(0, 90), y: number(0, 90), w: number(10, 100), size: number(12, 90) }) },
  Space: { size: number(0, 300) },
  Line: {},
  Heading: { value: text(200), level: choice("h1", "h2", "h3") },
  Words: { value: words(5000) },
  Button: { value: text(40), kind: choice("full", "line", "text"), to: link },
  Picture: { pic: picture, alt: text(200), fit: choice("contain", "cover"), ratio: choice("square", "wide", "tall"), to: link },
  List: { rows: list(24, { title: text(200) }) },
  Hero: { title: text(120), words: words(600), button: text(40), to: link, pic: picture },
  Products: { title: text(120), ...products, row: whole(1, 6), price: { kind: "yes", on: true }, badge: text(40), button: text(40) },
  Categories: { title: text(120), rows: list(12, { title: text(60), pic: picture, to: link }) },
  Offer: { title: text(120), text: text(200), code: text(40), to: link },
  Trust: { rows: list(12, { title: text(120), text: text(200) }) },
  Slides: { rows: list(12, { title: text(120), text: words(600), pic: picture, to: link }) },
  Questions: { rows: list(30, { title: text(200), text: words(2000) }) },
  Marquee: { text: text(200) },
  Numbers: { rows: list(8, { title: text(40), text: text(120) }) },
} satisfies Record<string, Fields>;
export type BlockName = keyof typeof blocks;

export type Block = { type: BlockName; props: { id: string } & Record<string, unknown> };
export type SitePage = { root: { props: Record<string, unknown> }; content: Block[] };
