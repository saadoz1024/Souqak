// Which pictures a page can show today. Server only. A product has the picture that its store uploaded, or else
// /design/<slug>.webp (see souqak.public_catalog), and most products have no such file.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { isOpen } from "./server/access-switches.ts";

export function productPicture(slug: string): string | null {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  return shownPicture(`/design/${slug}.webp`);
}

/** The picture of a public product, or null when it names one of our own files that does not exist. */
export function shownPicture(image: string): string | null {
  const file = /^\/design\/((?:[\w-]+\/)*[\w-]+\.\w+)$/.exec(image)?.[1];
  return !file || existsSync(join(process.cwd(), "public", "design", file)) ? image || null : null;
}

/** The logo of a store, from the id of its file. It opens only while the pages of the stores do (lib/server/files.ts). */
export const shownLogo = (fileId: string | null): string | null =>
  fileId && isOpen("stores") ? `/api/files/${fileId}` : null;
