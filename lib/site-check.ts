// Checks a website page against lib/site-blocks.ts. The server refuses what fails here, and the editor may
// ask first with the same function. Unknown names are errors, never dropped in silence.
import {
  isEmpty, list, matching, ok, oneOf, required, shape, slug, text, wrong, yesNo,
  type Checked, type Errors, type FieldError, type Rule,
} from "./field-rules.ts";
import { blocks, contacts, limits, look, policies, root, targets, type Field, type Fields, type SitePage } from "./site-blocks.ts";

type Seen = { blocks: number; ids: Set<string>; products: Set<string>; files: Set<string> };

/** Puck leaves a field out or sends null when nothing was chosen. Both are fine for every field. */
const open = (rule: Rule): Rule => raw => raw === null ? ok(null) : rule(raw);
const hex = matching(/^#[0-9a-f]{6}$/);
const colour: Rule = raw => hex(typeof raw === "string" ? raw.toLowerCase() : raw);
const moment: Rule = raw => typeof raw === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?Z$/.test(raw)
  && !Number.isNaN(Date.parse(raw)) ? ok(new Date(raw).toISOString()) : wrong("invalid");
/** Three decimals are enough. The database writes a number such as 5e-324 out in full. */
const number = (min: number, max: number, whole = false): Rule => raw =>
  typeof raw === "number" && raw >= min && raw <= max && (!whole || Number.isInteger(raw)) ? ok(Math.round(raw * 1000) / 1000) : wrong("invalid");
const blockId = matching(/^[A-Za-z0-9_-]{1,64}$/);

const written = (max: number, lines?: boolean): Rule => {
  const one = text(max, lines);
  const both = shape({ ar: one, en: one }, true);
  return raw => typeof raw === "string" ? one(raw) : both(raw);
};

function ruleOf(field: Field, seen: Seen, depth: number): Rule {
  const noted = (set: Set<string>): Rule => raw => {
    const checked = slug(raw);
    if ("value" in checked) set.add(checked.value as string);
    return checked;
  };
  switch (field.kind) {
    case "text": return written(field.max, field.lines);
    case "number": return number(field.min, field.max, field.whole);
    case "choice": return oneOf(...field.of);
    case "yes": return yesNo;
    case "colour": return colour;
    case "moment": return moment;
    case "picture": return shape({ file: required(noted(seen.files)) });
    case "products": return list(shape({ product: required(noted(seen.products)) }), field.max);
    case "link": return raw => {
      const kind = (raw as { kind?: unknown } | undefined)?.kind;
      const known = typeof kind === "string" && Object.hasOwn(targets, kind);
      const which = known ? targets[kind as keyof typeof targets] : null;
      const rule = which === "product" ? noted(seen.products) : which === "category" ? slug
        : which === "policy" ? oneOf(...policies) : which === "contact" ? oneOf(...contacts) : blockId;
      return shape({ kind: required(oneOf(...Object.keys(targets))), ...(which && { [which]: required(rule) }) })(raw);
    };
    case "list": return list(formOf(field.of, seen, depth), field.max, true);
    case "slot": return blocksRule(seen, depth + 1);
  }
}

const formOf = (fields: Fields, seen: Seen, depth: number): Rule => shape(Object.fromEntries(
  Object.entries(fields).map(([name, field]) => [name, open(ruleOf(field, seen, depth))])), true);

// The look has no ids and no slots, so one rule serves every block.
const nothing = (): Seen => ({ blocks: 0, ids: new Set(), products: new Set(), files: new Set() });
const oneLook = open(formOf(look, nothing(), 0));
const looks = open(shape({ all: oneLook, phone: oneLook }, true));

function blocksRule(seen: Seen, depth: number): Rule {
  const id: Rule = raw => {
    const checked = blockId(raw);
    if ("errors" in checked) return checked;
    if (seen.ids.has(checked.value as string)) return wrong("duplicate");
    seen.ids.add(checked.value as string);
    return checked;
  };
  const block: Rule = raw => {
    if (++seen.blocks > limits.blocks) return wrong("too_many");
    const type = (raw as { type?: unknown } | null)?.type;
    if (typeof type !== "string" || !Object.hasOwn(blocks, type))
      return shape({ type: required(() => wrong("not_supported")) }, true)({ type });
    const own = formOf(blocks[type as keyof typeof blocks], seen, depth);
    // The id and the look are taken out first, so that each part names its own mistakes.
    return shape({ type: ok, props: props => {
      if (!props || typeof props !== "object" || Array.isArray(props)) return wrong("invalid");
      const { id: givenId, look: givenLook, ...rest } = props as Record<string, unknown>;
      const parts = [shape({ id: required(id) })({ id: givenId }),
        givenLook === undefined ? ok({}) : shape({ look: looks })({ look: givenLook }), own(rest)];
      const errors = Object.assign({}, ...parts.map(part => "errors" in part ? part.errors : {})) as Errors;
      return Object.keys(errors).length ? { errors }
        : ok(Object.assign({}, ...parts.map(part => (part as { value: object }).value)));
    } })(raw);
  };
  return raw => depth > limits.depth && Array.isArray(raw) && raw.length ? wrong("too_many") : list(block, limits.blocks, true)(raw);
}

/** Enough for a person to correct. A hostile page must not get a long answer. */
const mostErrors = 50;

/** The cleaned page, or errors by path such as "content.0.props.title". */
export function checkSitePage(raw: unknown): { value: SitePage } | { errors: Errors } {
  const seen = nothing();
  if (isEmpty(raw)) return { errors: { data: "required" } };
  let size: number;
  try {
    size = new TextEncoder().encode(JSON.stringify(raw)).length;
  } catch {
    return { errors: { data: "invalid" } };
  }
  if (size > limits.bytes) return { errors: { data: "too_long" } };
  const checked: Checked = shape({
    root: raw => shape({ props: raw => (raw === undefined ? ok({}) : formOf(root, seen, 0)(raw)) })(raw ?? {}),
    content: required(blocksRule(seen, 1)),
    // Older Puck pages kept nested blocks here. Ours live in slots, so it is always empty.
    zones: raw => raw === undefined || (raw && typeof raw === "object" && !Object.keys(raw).length) ? ok(null) : wrong("not_supported"),
  })(raw);
  const errors: [string, FieldError][] = "errors" in checked
    ? Object.entries(checked.errors).map(([path, code]) => [path || "data", code]) : [];
  if (seen.products.size > limits.products) errors.push(["products", "too_many"]);
  if (seen.files.size > limits.files) errors.push(["files", "too_many"]);
  if (errors.length) return { errors: Object.fromEntries(errors.slice(0, mostErrors)) };
  const { root: whole, content } = (checked as { value: SitePage }).value;
  return { value: { root: whole, content } };
}
