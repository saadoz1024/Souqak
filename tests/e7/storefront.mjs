import { execFileSync } from "node:child_process";
import { registerHooks } from "node:module";

// Load only the committed pure TypeScript modules. No checkout, build, server or current branch lookup.
export const revision = "8b56740a1df53ba7836b52bd0529eed0731026f2";
const modules = new Set(["data.ts", "labels.ts", "public-catalog.ts", "catalog.ts", "filters.ts"]);
const prefix = "souqak-fixture:";
export async function storefront() {
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith("./") && modules.has(specifier.slice(2))) {
        return { url: prefix + specifier.slice(2), shortCircuit: true };
      }
      if (context.parentURL?.startsWith(prefix)) throw new Error("Unexpected storefront import");
      return next(specifier, context);
    },
    load(url, context, next) {
      if (!url.startsWith(prefix)) return next(url, context);
      const name = url.slice(prefix.length);
      if (!modules.has(name)) throw new Error("Unexpected storefront file");
      const source = execFileSync("git", ["--no-lazy-fetch", "show", revision + ":lib/" + name], { encoding: "utf8" });
      return { format: "module-typescript", shortCircuit: true, source };
    },
  });
  try {
    const { entries, stores, categories } = await import("./data.ts");
    const { queryCatalog } = await import("./public-catalog.ts");
    const { filterProducts } = await import("./filters.ts");
    const { publicCatalog } = await import("./catalog.ts");
    return { entries, stores, categories, queryCatalog, publicCatalog, filterProducts };
  } finally {
    hook.deregister();
  }
}
