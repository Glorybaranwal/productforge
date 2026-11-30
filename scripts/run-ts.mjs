/**
 * Runs a TypeScript file, or a vitest suite, under plain node.
 *
 *   node --experimental-strip-types scripts/run-ts.mjs src/modules/sprints/planner.ts
 *   node --experimental-strip-types scripts/run-ts.mjs --suite tests/integration/sprints/x.test.ts
 *
 * A fallback for environments where no test runner's native binding is installable; `pnpm test`
 * remains the real runner. `--suite` collects with scripts/lib/vitest-shim.mjs and then runs.
 */
import { register } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

process.env.REPO ??= resolve(import.meta.dirname, "..");
process.env.DATA_DRIVER ??= "memory";
register(new URL("./lib/ts-resolve-hooks.mjs", import.meta.url));

const args = process.argv.slice(2);
const suite = args[0] === "--suite";
const target = suite ? args[1] : args[0];
if (!target) {
  console.error("usage: run-ts.mjs [--suite] <file.ts>");
  process.exit(2);
}

const shim = suite ? await import("./lib/vitest-shim.mjs") : null;
await import(pathToFileURL(resolve(target)).href);
if (shim) await shim.__run();
