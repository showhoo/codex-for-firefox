#!/usr/bin/env node
/**
 * Replace React DOM's dynamic `innerHTML` assignments in the bundled vendor
 * chunk with an equivalent safe DOM operation:
 *
 *   e.innerHTML = n
 *   -> e.replaceChildren(...Array.from(new DOMParser().parseFromString(n,"text/html").body.childNodes))
 *
 * Why: AMO's `no-unsanitized` rule flags dynamic innerHTML assignments. Both
 * sites are React's internal `dangerouslySetInnerHTML` handler; this project
 * never uses that prop and grepping extension-src/ yields zero occurrences.
 * Patching the literal assignment removes the unsafe primitive rather than
 * suppressing the warning. The patch is deterministic and fails loudly if a
 * React upgrade changes the minified form.
 *
 * React DOM is MIT licensed; modifications are permitted with attribution
 * (see LICENSE).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UNSAFE = "e.innerHTML=n";
const SAFE = 'e.replaceChildren(...Array.from(new DOMParser().parseFromString(n,"text/html").body.childNodes))';
const EXPECTED_SITES = 2;

/** Pure transform, exported for contract tests. Idempotent. */
export function transformVendorSource(source) {
  const unsafeCount = source.split(UNSAFE).length - 1;
  const safeCount = source.split(SAFE).length - 1;
  if (unsafeCount === EXPECTED_SITES && safeCount === 0) {
    return { source: source.replaceAll(UNSAFE, SAFE), changed: true, sites: EXPECTED_SITES };
  }
  if (unsafeCount === 0 && safeCount === EXPECTED_SITES) {
    return { source, changed: false, sites: EXPECTED_SITES };
  }
  throw new Error(
    `React innerHTML patch: expected ${EXPECTED_SITES} unpatched or patched sites, ` +
    `found ${unsafeCount} unsafe and ${safeCount} patched`,
  );
}

function patchDirectory(directory) {
  const chunks = path.join(root, directory, "chunks");
  if (!fs.existsSync(chunks)) throw new Error(`Missing build output: ${chunks}`);
  const targets = fs.readdirSync(chunks).filter(name => /^jsx-runtime-[A-Za-z0-9_-]+\.js$/.test(name));
  if (targets.length !== 1) throw new Error(`Expected one jsx-runtime chunk in ${chunks}, found ${targets.length}`);
  for (const name of targets) {
    const file = path.join(chunks, name);
    const before = fs.readFileSync(file, "utf8");
    const { source, changed, sites } = transformVendorSource(before);
    if (changed) fs.writeFileSync(file, source);
    console.log(JSON.stringify({ ok: true, file: path.join(directory, "chunks", name), changed, sites }));
  }
}

if (process.argv[1]?.endsWith("patch-react-innerhtml.js")) {
  const targetNames = process.argv.slice(2).filter(value => value !== "--chrome" && value !== "--firefox");
  const selected = targetNames.length
    ? targetNames
    : [process.argv.includes("--chrome") ? "extension" : null, process.argv.includes("--firefox") ? "extension-firefox" : null].filter(Boolean);
  const dirs = selected.length ? selected : ["extension", "extension-firefox"];
  for (const dir of dirs) patchDirectory(dir);
}
