// Turns the design options of a block (`look` in lib/site-blocks.ts) into CSS. Only names, numbers in their range and
// colours get through, so nothing that a person typed ever becomes CSS by itself.
import { look, type Field } from "./site-blocks.ts";

export const siteFonts: Record<string, string> = {
  "readex-pro": '"Readex Pro Variable"', alexandria: '"Alexandria Variable"', inter: '"Inter Variable"', "inter-tight": '"Inter Tight Variable"',
};
const hover: Record<string, string> = { lift: "translate:0 -8px", grow: "scale:1.05", fade: "opacity:.6" };
const plain: Record<string, [property: string, unit?: string]> = {
  width: ["max-width", "px"], minh: ["min-height", "px"], pt: ["padding-block-start", "px"], pb: ["padding-block-end", "px"],
  ps: ["padding-inline-start", "px"], pe: ["padding-inline-end", "px"], mt: ["margin-block-start", "px"], mb: ["margin-block-end", "px"],
  gap: ["gap", "px"], ai: ["align-items"], order: ["order"], fs: ["font-size", "px"], fw: ["font-weight"], lh: ["line-height"],
  ta: ["text-align"], col: ["color"], op: ["opacity"], bw: ["border-width", "px"], bs: ["border-style"], bc: ["border-color"],
  r: ["border-radius", "px"], rot: ["rotate", "deg"], sc: ["scale"],
};

function clean(field: Field, value: unknown): string | number | boolean | undefined {
  if (field.kind === "number") return typeof value === "number" && value >= field.min && value <= field.max ? value : undefined;
  if (field.kind === "choice") return field.of.find(one => one === value);
  if (field.kind === "colour") return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
  return field.kind === "yes" && typeof value === "boolean" ? value : undefined;
}

type Values = Record<string, string | number | boolean>;
const cleaned = (given: unknown): Values => Object.fromEntries(Object.entries(look).flatMap(([key, field]) => {
  const value = clean(field, ((given ?? {}) as Record<string, unknown>)[key]);
  return value === undefined ? [] : [[key, value]];
}));

function rules(name: string, v: Values): string {
  const out = Object.entries(v).flatMap(([key, value]) => plain[key] ? [`${plain[key][0]}:${value}${plain[key][1] ?? ""}`] : []);
  if (v.cols) out.push(`display:grid;grid-template-columns:repeat(${v.cols},minmax(0,1fr))`);
  if (v.self) out.push(`margin-inline:${v.self === "start" ? "0 auto" : v.self === "end" ? "auto 0" : "auto"}`);
  if (v.sticky !== undefined) out.push(v.sticky ? "position:sticky;top:0;z-index:5" : "position:static");
  if (v.font) out.push(`font-family:${siteFonts[String(v.font)]},sans-serif`);
  if (v.bg) out.push(v.bg2 ? `background:linear-gradient(${v.ang ?? 90}deg,${v.bg},${v.bg2})` : `background:${v.bg}`);
  if (v.bw && !v.bs) out.push("border-style:solid");
  if (v.sh) out.push(`box-shadow:0 ${Number(v.sh) / 3}px ${v.sh}px #16152433`);
  if (v.ent && v.ent !== "none") out.push(`animation:shop-${v.ent} .7s both`);
  if (v.hide) out.push("display:none!important");
  return (out.length ? `.${name}{${out.join(";")}}` : "") + (hover[String(v.hov)] ? `.${name}:hover{${hover[String(v.hov)]}}` : "");
}

/** The class of one block. Ids are letters, digits, "-" and "_" already; this holds for a page that nobody checked too. */
export const blockClass = (id: unknown) => "b-" + String(id).replace(/[^\w-]/g, "");

/** The CSS of one block: for all devices, then what phones change. */
export function lookCss(id: unknown, given: unknown): string {
  const { all, phone } = (given ?? {}) as { all?: unknown; phone?: unknown };
  const name = blockClass(id), small = cleaned(phone), everywhere = cleaned(all), wide: Values = {};
  // "No", 0 and "none" make no CSS, so they cannot undo a rule for all devices. Where phones choose something else, that rule stays off phones.
  for (const key of ["hide", "sh", "ent", "hov"]) if (key in small && key in everywhere) {
    wide[key] = everywhere[key]!;
    delete everywhere[key];
  }
  const large = rules(name, wide), little = rules(name, small);
  return rules(name, everywhere) + (large && `@media not all and (max-width:600px){${large}}`) + (little && `@media(max-width:600px){${little}}`);
}

// ---------------------------------------------------------------- The store's colour, and words that stay readable with it

const channels = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
const light = (rgb: number[]) => {
  const [r = 0, g = 0, b = 0] = rgb.map(one => one / 255).map(one => one <= 0.04045 ? one / 12.92 : ((one + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ink = "#161524";

/** White on a dark colour and dark on a light one, whichever is easier to read. */
export const onAccent = (hex: string) => {
  const back = light(channels(hex));
  return 1.05 / (back + 0.05) >= (back + 0.05) / (light(channels(ink)) + 0.05) ? "#ffffff" : ink;
};

/** The same colour, darkened until words in it reach 4.5 to 1 on white and on the light grey of the store (#eceef3). */
export function readable(hex: string): string {
  let rgb = channels(hex);
  const ground = light(channels("#eceef3"));
  while ((ground + 0.05) / (light(rgb) + 0.05) < 4.5) rgb = rgb.map(one => Math.floor(one * 0.95));
  return "#" + rgb.map(one => one.toString(16).padStart(2, "0")).join("");
}
