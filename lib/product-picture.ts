// Which products have a picture today. Server only. The shop shows /design/<slug>.webp (see
// souqak.public_catalog) until uploads open, and most products have no such file.
import { existsSync } from "node:fs";
import { join } from "node:path";

export function productPicture(slug: string): string | null {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  return shownPicture(`/design/${slug}.webp`);
}

/** The picture of a public product, or null when it names one of our own files that does not exist. */
export function shownPicture(image: string): string | null {
  const file = /^\/design\/((?:[\w-]+\/)*[\w-]+\.\w+)$/.exec(image)?.[1];
  return !file || existsSync(join(process.cwd(), "public", "design", file)) ? image || null : null;
}
