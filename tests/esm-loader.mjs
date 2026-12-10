// Tiny ESM loader hook so `node --test` resolves Vite-style extensionless
// relative imports (e.g. `../db.server` -> `../db.server.js`) and JSON imports.
import { access, readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (
      err.code === "ERR_MODULE_NOT_FOUND" &&
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !/\.(m?js|cjs|jsx|json)$/i.test(specifier) &&
      context.parentURL
    ) {
      const base = new URL(specifier + ".js", context.parentURL);
      try {
        await access(fileURLToPath(base));
        return { url: pathToFileURL(fileURLToPath(base)).href, shortCircuit: true };
      } catch {
        // fall through to original error
      }
    }
    throw err;
  }
}

export async function load(url, context, nextLoad) {
  if (url.endsWith(".json")) {
    const raw = await readFile(fileURLToPath(url), "utf8");
    return {
      format: "module",
      source: `export default ${raw};`,
      shortCircuit: true,
    };
  }
  return nextLoad(url, context);
}
