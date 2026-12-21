import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import {
  artworkGroups,
  type Artwork,
} from "../../../../components/vendor-onboarding/artwork";

// Vendor fixtures are available only from their opt-in loopback review server.
export function canViewVendorPreview(input: Pick<Headers, "get">) {
  const origin = process.env.SOUQAK_DASHBOARD_ORIGIN;
  const port = /^http:\/\/127\.0\.0\.1:([1-9]\d{3,4})$/.exec(origin ?? "")?.[1];
  if (
    !port ||
    Number(port) < 1024 ||
    Number(port) > 65535 ||
    process.env.SOUQAK_LOCAL_VENDOR_ONBOARDING !== "1" ||
    process.env.RENDER !== undefined ||
    process.env.VERCEL !== undefined ||
    process.env.SOUQAK_PREVIEW_MODE !== undefined ||
    Object.hasOwn(globalThis, "souqakGatedOrigin")
  )
    return false;

  const host = `127.0.0.1:${port}`;
  return (
    input.get("host") === host &&
    input.get("forwarded") === null &&
    Object.entries({
      origin,
      "x-forwarded-host": host,
      "x-forwarded-port": port,
      "x-forwarded-proto": "http",
      "x-forwarded-for": "127.0.0.1",
    }).every(([name, expected]) => {
      const value = input.get(name);
      return value === null || value === expected;
    })
  );
}

export async function readOnboardingArtwork(input: Pick<Headers, "get">) {
  if (!canViewVendorPreview(input)) return;
  const folder = process.env.SOUQAK_VENDOR_ONBOARDING_ARTWORK;
  if (!folder || !isAbsolute(folder)) return;

  try {
    const entries = await Promise.all(
      artworkGroups.flatMap(([group, names]) =>
        names.map(async (name) => {
          const file = await readFile(join(folder, group, `${name}.svg`));
          return [
            name,
            `data:image/svg+xml;base64,${file.toString("base64")}`,
          ] as const;
        }),
      ),
    );
    return Object.fromEntries(entries) as Artwork;
  } catch {
    return undefined;
  }
}
