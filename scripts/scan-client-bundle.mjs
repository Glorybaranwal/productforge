// `pnpm scan:client` — fails if anything key-shaped reached the browser bundle (SEC-04).
// Runs after `pnpm build` in CI, on .next/static, which is exactly what a visitor downloads.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { scanText } from "./lib/client-scan.mjs";

const ROOT = process.argv[2] ?? ".next/static";
/** Source maps are served too, and they carry the original text, so they are scanned as well. */
const READABLE = /\.(js|mjs|cjs|css|json|map|txt|html)$/;

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...files(full));
    else if (READABLE.test(name)) out.push(full);
  }
  return out;
}

let list;
try {
  list = files(ROOT);
} catch {
  console.error(`No client bundle at ${ROOT}. Run \`pnpm build\` first.`);
  process.exit(1);
}
if (!list.length) {
  console.error(`${ROOT} holds no readable files — the build looks wrong, so nothing was checked.`);
  process.exit(1);
}

let findings = 0;
for (const file of list) {
  for (const f of scanText(readFileSync(file, "utf8"))) {
    findings += 1;
    console.error(`${file}:${f.line}  ${f.rule}: looks like ${f.what} (${f.sample})`);
  }
}

if (findings) {
  console.error(
    `\n${findings} possible secret(s) in the client bundle. Anything here is downloaded by every ` +
      `visitor: move the code behind a server boundary, or stop putting the value in NEXT_PUBLIC_*.`,
  );
  process.exit(1);
}
console.log(`Client bundle clean: ${list.length} files in ${ROOT}, no key-shaped strings.`);
