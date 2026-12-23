// Where the blocks of a page stand: the page itself and the places inside boxes and columns. No screen parts in here.
import { blocks, limits, type Block, type BlockName } from "./site-blocks.ts";

/** Puck's own name for the page itself. A place inside a block is "<id of the block>:<field>". */
export const pageZone = "root:default-zone";
export type Zone = { zone: string; list: Block[] };
export type Spot = { zone: string; index: number };

const slotNames = (type: BlockName) => Object.entries(blocks[type] ?? {}).filter(([, field]) => (field as { kind: string }).kind === "slot").map(([name]) => name);

/** The places inside one block. */
export const zonesOf = ({ type, props }: Block): (Zone & { field: string })[] =>
  slotNames(type).map(field => ({ field, zone: `${props.id}:${field}`, list: (props[field] ?? []) as Block[] }));

/** Every place of the page, from the top. `inside` are the blocks around it, `depth` how deep a block in it stands. */
export function allZones(content: Block[]): (Zone & { field: string; owner: Block | null; inside: string[]; depth: number })[] {
  const walk = (list: Block[], inside: string[]): ReturnType<typeof allZones> => list.flatMap(block => zonesOf(block).flatMap(one => {
    const around = [...inside, block.props.id];
    return [{ ...one, owner: block, inside: around, depth: around.length + 1 }, ...walk(one.list, around)];
  }));
  return [{ zone: pageZone, list: content, field: "", owner: null, inside: [], depth: 1 }, ...walk(content, [])];
}

export function spotOf(content: Block[], id: string): Spot | null {
  for (const { zone, list } of allZones(content)) {
    const index = list.findIndex(({ props }) => props.id === id);
    if (index >= 0) return { zone, index };
  }
  return null;
}

/** How many blocks stand inside each other, this one counted. */
const height = (block: Block): number => 1 + Math.max(0, ...zonesOf(block).flatMap(({ list }) => list.map(height)));

/** The places a block can move to: not into itself, and not deeper than the server takes. */
export const placesFor = (content: Block[], block: Block) =>
  allZones(content).filter(({ inside, depth }) => !inside.includes(block.props.id) && depth + height(block) - 1 <= limits.depth);

/** Where a new block goes: into the place that was asked for, after the chosen block, or at the end, above the footer. */
export function newSpot(content: Block[], chosen: string | null, asked: string | null): Spot {
  const zone = asked && allZones(content).find(one => one.zone === asked);
  if (zone) return { zone: zone.zone, index: zone.list.length };
  const after = chosen && spotOf(content, chosen);
  if (after) return { zone: after.zone, index: after.index + 1 };
  const last = content.at(-1)?.type;
  return { zone: pageZone, index: content.length - (last === "SqFooter" || last === "Footer" ? 1 : 0) };
}
