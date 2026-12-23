// The small drawn picture of each block, for the list to add from. Drawn from left to right on 72 by 44; the screen
// mirrors it in Arabic. tests/site-editor.test.ts fails when a block has no picture or two blocks have the same one.
import type { BlockName } from "./site-blocks.ts";

/** Strong, middle and soft purple, grey for words, dark, white, and an empty dashed place. */
export type Tone = "strong" | "middle" | "soft" | "grey" | "dark" | "white" | "place";
/** A box with its corner, or a drawn line. */
export type Piece = [tone: Tone, x: number, y: number, width: number, height: number, corner?: number] | [tone: Tone, line: string];

const lines = (tone: Tone, x: number, y: number, ...widths: number[]): Piece[] => widths.map((width, at) => [tone, x, y + at * 6, width, 3, 1.5]);
const across = (xs: number[], draw: (x: number, at: number) => Piece[]) => xs.flatMap(draw);
const product = (y: number) => (x: number): Piece[] => [["soft", x, y, 13, 13, 2], ["grey", x, y + 15, 10, 2, 1], ["strong", x, y + 19, 6, 2, 1]];
const four = [5, 21, 38, 54];

export const blockShapes: Record<BlockName, Piece[]> = {
  SqHeader: [["grey", 6, 7, 8, 2, 1], ["grey", 17, 7, 8, 2, 1], ["grey", 28, 7, 8, 2, 1], ["strong", 6, 19, 15, 6, 2], ["soft", 25, 17, 28, 10, 5], ["strong", 57, 17, 10, 10, 3], ["grey", 0, 35, 72, 1]],
  Header: [["strong", 6, 19, 15, 6, 2], ["soft", 25, 17, 28, 10, 5], ["strong", 57, 17, 10, 10, 3], ["grey", 0, 32, 72, 1]],
  Bar: [["strong", 0, 16, 72, 12], ["white", 20, 20.5, 32, 3, 1.5]],
  SqFooter: [["soft", 0, 10, 72, 34], ["strong", 6, 16, 12, 4, 2], ...across([24, 40, 56], x => lines("grey", x, 16, 11, 8, 10)), ["grey", 22, 38, 28, 2, 1]],
  Footer: [["dark", 0, 20, 72, 24], ["white", 6, 27, 14, 4, 2], ["grey", 6, 35, 24, 2, 1], ["grey", 44, 28, 9, 2, 1], ["grey", 57, 28, 9, 2, 1]],
  SqBanner: [["dark", 4, 7, 64, 30, 4], ["white", 10, 14, 26, 4, 2], ["middle", 10, 21, 17, 3, 1.5], ["strong", 10, 27, 13, 6, 2]],
  SqTwo: [["strong", 4, 10, 31, 24, 3], ["white", 8, 16, 16, 3, 1.5], ["white", 8, 24, 9, 5, 2], ["soft", 37, 10, 31, 24, 3], ["dark", 41, 16, 16, 3, 1.5], ["dark", 41, 24, 9, 5, 2]],
  SqTiles: across([4, 37], (x, at) => [[at ? "soft" : "dark", x, 4, 31, 17, 3], [at ? "strong" : "white", x + 4, 9, 14, 3, 1.5], [at ? "strong" : "middle", x, 23, 31, 17, 3], ["white", x + 4, 28, 14, 3, 1.5]]),
  Hero: [["dark", 5, 9, 27, 5, 2], ["grey", 5, 18, 24, 2, 1], ["grey", 5, 22, 19, 2, 1], ["strong", 5, 28, 14, 7, 2], ["soft", 38, 6, 30, 32, 3]],
  MgHero: [["soft", 14, 3, 44, 38, 19], ["dark", 18, 12, 36, 5, 2.5], ["strong", 25, 20, 22, 3, 1.5], ["strong", 28, 27, 16, 7, 3.5]],
  Slides: [["soft", 0, 8, 9, 24, 2], ["middle", 12, 8, 48, 24, 3], ["white", 17, 14, 22, 4, 2], ["white", 17, 22, 30, 2, 1], ["soft", 63, 8, 9, 24, 2], ["strong", 30, 36, 5, 3, 1.5], ["grey", 38, 36, 3, 3, 1.5], ["grey", 43, 36, 3, 3, 1.5]],
  Offer: [["strong", 0, 6, 72, 32], ["white", 18, 12, 36, 4, 2], ["middle", 24, 19, 24, 2, 1], ["white", 25, 25, 22, 8, 2], ["strong", 30, 28, 12, 2, 1]],
  SqDeals: [["dark", 5, 5, 18, 4, 2], ...across([46, 53, 60], x => [["dark", x, 4, 6, 6, 1.5]]), ...across(four, product(15))],
  Products: [["dark", 5, 5, 18, 4, 2], ...across(four, product(15))],
  MgMarquee: [...across([-7, 10, 27, 44, 61], product(9)), ["strong", "M27 38h18m-4-3 4 3-4 3"]],
  SqCats: [["dark", 5, 5, 18, 4, 2], ...across(four, x => [["soft", x, 14, 13, 17, 3], ["grey", x + 2, 34, 9, 3, 1.5]])],
  Categories: [["dark", 27, 5, 18, 4, 2], ...across(four, x => [["soft", x, 15, 13, 13, 6.5], ["grey", x + 2, 32, 9, 3, 1.5]])],
  Heading: [["dark", 6, 17, 46, 9, 2]],
  Words: lines("grey", 6, 9, 60, 57, 60, 52, 34),
  Button: [["strong", 18, 14, 36, 16, 5], ["white", 27, 20.5, 18, 3, 1.5]],
  Picture: [["soft", 8, 5, 56, 34, 3], ["middle", 16, 11, 8, 8, 4], ["strong", "M12 35 28 21l9 8 10-13 13 19z"]],
  List: across([7, 16, 25, 34], (y, at) => [["strong", 8, y, 4, 4, 2], ["grey", 16, y + 0.5, [42, 34, 46, 30][at]!, 3, 1.5]]),
  MgBento: [["middle", 4, 4, 41, 17, 3], ["soft", 47, 4, 21, 17, 3], ["soft", 4, 23, 21, 17, 3], ["middle", 27, 23, 41, 17, 3]],
  Trust: across([4, 27, 50], x => [["soft", x, 9, 18, 26, 3], ["strong", x + 3, 13, 5, 5, 2.5], ["dark", x + 3, 22, 11, 2, 1], ["grey", x + 3, 27, 12, 2, 1]]),
  Questions: across([5, 18, 31], (y, at) => [["soft", 6, y, 60, 10, 3], ["dark", 10, y + 3.5, [28, 34, 22][at]!, 3, 1.5], ["strong", `M56 ${y + 4}l3 3 3-3`]]),
  Numbers: across([6, 29, 52], x => [["strong", x, 12, 14, 10, 2], ["grey", x + 1, 27, 12, 3, 1.5]]),
  MgNumbers: [...across([8, 23, 38, 53], (x, at) => [[at === 3 ? "strong" : "middle", x, 28 - at * 6, 11, 6 + at * 6, 2]] as Piece[]), ["grey", 6, 38, 60, 2, 1]],
  Marquee: [["grey", -8, 15, 22, 5, 2.5], ["dark", 19, 15, 34, 5, 2.5], ["grey", 58, 15, 22, 5, 2.5], ["strong", "M27 31h18m-4-3 4 3-4 3"]],
  Box: [["place", 8, 6, 56, 32, 4], ["grey", 16, 14, 30, 3, 1.5], ["grey", 16, 20, 38, 3, 1.5], ["strong", 16, 27, 13, 6, 2]],
  Columns: [["place", 5, 6, 29, 32, 3], ["place", 38, 6, 29, 32, 3], ...lines("grey", 10, 14, 19, 15, 17), ["soft", 43, 12, 19, 20, 2]],
  Free: [["place", 4, 4, 64, 36, 3], ["dark", 10, 9, 24, 5, 2], ["middle", 44, 12, 16, 13, 2], ["grey", 20, 21, 16, 3, 1.5], ["strong", 33, 31, 13, 5, 2]],
  Space: [["grey", 6, 5, 60, 3, 1.5], ["strong", "M36 13v18m-4-14 4-4 4 4m-8 10 4 4 4-4"], ["grey", 6, 36, 60, 3, 1.5]],
  Line: [["grey", 6, 9, 38, 3, 1.5], ["strong", 0, 21, 72, 2], ["grey", 6, 32, 46, 3, 1.5]],
};
