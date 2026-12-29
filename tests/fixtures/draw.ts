// Draws our components on the server without Next: imported styles and Next's parts get small stand-ins.
// Import this file first, then load the component with `component("store/search")`.
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const stand = (code: string) => "data:text/javascript," + encodeURIComponent(code);
const react = import.meta.resolve("react");
// `import css from "x.module.css"` gives the class name back. A name the file does not have becomes "MISSING".
const styles = (url: string) => {
  const names = [...new Set([...readFileSync(fileURLToPath(url), "utf8").matchAll(/\.(-?[a-z_][\w-]*)/gi)].map(m => m[1]))];
  return `const names = new Set(${JSON.stringify(names)}); export default new Proxy({}, { get: (_, n) => names.has(n) ? n : "MISSING-" + String(n) })`;
};
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "next/link") return { shortCircuit: true, url: stand(
      `import { createElement } from ${JSON.stringify(react)}; export default ({ scroll, ...props }) => createElement("a", props)`) };
    if (specifier === "next/navigation") return { shortCircuit: true, url: stand("export const useRouter = () => ({ push() {}, refresh() {} })") };
    if (/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) && context.parentURL?.includes("/components/")) {
      for (const end of [".tsx", ".ts"]) try { return next(specifier + end, context); } catch { /* the other ending */ }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith(".module.css")) return { format: "module", shortCircuit: true, source: styles(url) };
    if (url.endsWith(".tsx")) return { format: "module", shortCircuit: true, source: ts.transpileModule(
      readFileSync(fileURLToPath(url), "utf8"),
      { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText };
    return next(url, context);
  },
});

/** A file of components/, without its ending. */
export const component = (name: string) => import(new URL(`../../components/${name}.tsx`, import.meta.url).href);
