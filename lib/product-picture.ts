// Which products have a picture today. Server only. The shop shows /design/<slug>.webp (see
// souqak.public_catalog) until uploads open, and most products have no such file.
import { existsSync } from "node:fs";
import { join } from "node:path";

export function productPicture(slug: string): string | null {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  return existsSync(join(process.cwd(), "public", "design", slug + ".webp")) ? `/design/${slug}.webp` : null;
}
