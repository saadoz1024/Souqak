import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

export async function readInvestorDemoBrand() {
  const directory = process.env.SOUQAK_INVESTOR_DEMO_ARTWORK;
  if (!directory || !isAbsolute(directory)) return undefined;

  try {
    const svg = await readFile(join(directory, "i006-brand-92901.svg"));
    const digest = createHash("sha256").update(svg).digest("hex");
    if (digest !== "79709e8f10dbcecc114cb45346af8d8ced17aa961f4b231a49f26a0199a93c19") return undefined;
    return `data:image/svg+xml;base64,${svg.toString("base64")}`;
  } catch {
    return undefined;
  }
}
