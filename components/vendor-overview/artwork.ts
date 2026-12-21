import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

const names = [
  "newBadge",
  "newWatermark",
  "compact-completedBadge",
  "completedWatermark",
  "compact-progressBadge",
  "progressWatermark",
  "pending",
  "available",
] as const;

export type VendorOverviewArtwork = Readonly<
  Record<(typeof names)[number], string>
>;

export async function readVendorOverviewArtwork() {
  const folder = process.env.SOUQAK_VENDOR_OVERVIEW_ARTWORK;
  if (!folder || !isAbsolute(folder)) return;
  try {
    const entries = await Promise.all(
      names.map(async (name) => {
        const image = await readFile(join(folder, `${name}.svg`));
        return [
          name,
          `data:image/svg+xml;base64,${image.toString("base64")}`,
        ] as const;
      }),
    );
    return Object.fromEntries(entries) as VendorOverviewArtwork;
  } catch {
    return undefined;
  }
}
