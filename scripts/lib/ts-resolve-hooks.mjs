/**
 * Module-resolution hooks that let plain node load this repo's TypeScript: "@/..." aliases,
 * TypeScript's extensionless imports, "vitest" mapped to a small shim, and "next/headers" to a stub.
 *
 * Why this exists: in the environment Claude reaches this repo from, no test runner starts --
 * vitest wants a rolldown native binding and tsx/`next build` want an esbuild one, and neither is
 * present for that platform. `node --experimental-strip-types` runs the real modules, so this is
 * the fallback that lets a change be executed before CI sees it. It is **not** the test runner:
 * `pnpm test` (vitest) is, on a developer machine and in CI. See scripts/run-ts.mjs.
 */
import { statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const isFile = (p) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

export async function resolve(specifier, context, next) {
  const root = process.env.REPO;
  let spec = specifier;
  if (spec === "vitest") spec = new URL("./vitest-shim.mjs", import.meta.url).href;
  // next/headers is exposed only to the bundler, so plain node cannot resolve it; vitest aliases it.
  if (spec === "next/headers") spec = new URL("./next-headers-stub.mjs", import.meta.url).href;
  if (spec === "next/server") spec = new URL("./next-server-stub.mjs", import.meta.url).href;
  if (spec === "next/navigation")
    spec = new URL("./next-navigation-stub.mjs", import.meta.url).href;
  if (spec.startsWith("@/") && root) spec = pathToFileURL(`${root}/${spec.slice(2)}`).href;
  try {
    return await next(spec, context);
  } catch (err) {
    let base = null;
    if (spec.startsWith("file://")) base = fileURLToPath(spec);
    else if (spec.startsWith("./") || spec.startsWith("../")) {
      try {
        base = fileURLToPath(new URL(spec, context.parentURL));
      } catch {
        base = null;
      }
    }
    if (!base) throw err;
    for (const cand of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
      if (isFile(cand)) return next(pathToFileURL(cand).href, context);
    }
    throw err;
  }
}
