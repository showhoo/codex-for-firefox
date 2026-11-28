import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "extension-firefox/manifest.json"), "utf8"));
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
if (manifest.version !== pkg.version || manifest.manifest_version !== 3 || manifest.browser_specific_settings?.gecko?.id !== "codex-for-firefox@showhoo.com") throw new Error("Firefox identity/version mismatch");
if (manifest.permissions.includes("debugger") || manifest.permissions.includes("tabGroups") || manifest.background.service_worker) throw new Error("Chromium-only manifest fields found in Firefox build");
if (manifest.permissions.includes("downloads")) throw new Error("Firefox build requests unused downloads permission");
if (manifest.browser_specific_settings.gecko_android) throw new Error("Desktop native-host extension must not advertise Android support");
if (!manifest.background.scripts?.length || !manifest.browser_specific_settings.gecko.data_collection_permissions) throw new Error("Firefox background/data declarations missing");

// React DOM ships two dynamic innerHTML assignments (its dangerouslySetInnerHTML
// handler). Neither is reachable from this project -- extension-src/ uses no
// innerHTML or dangerouslySetInnerHTML -- and scripts/patch-react-innerhtml.js
// rewrites both at build time to replaceChildren(createContextualFragment(...)).
// No warning allowlist: any validator warning now fails the release gate.
const chunkDir = path.join(root, "extension-firefox", "chunks");
const chunks = fs.readdirSync(chunkDir).filter(name => /^jsx-runtime-[A-Za-z0-9_-]+\.js$/.test(name));
if (chunks.length !== 1) throw new Error(`Expected one React vendor chunk, found ${chunks.length}`);
const vendor = fs.readFileSync(path.join(chunkDir, chunks[0]), "utf8");
const SAFE = 'e.replaceChildren(...Array.from(new DOMParser().parseFromString(n,"text/html").body.childNodes))';
if (vendor.includes("e.innerHTML=n")) throw new Error("React vendor innerHTML assignment was not patched");
if (vendor.split(SAFE).length - 1 !== 2) throw new Error("React vendor innerHTML patch is missing or was altered");

const result = JSON.parse(execFileSync(process.execPath, [path.join(root, "node_modules/web-ext/bin/web-ext.js"), "lint", "--source-dir", path.join(root, "extension-firefox"), "--output", "json"], { encoding: "utf8", cwd: root }));
if (result.errors.length || result.notices.length || result.warnings.length) throw new Error(JSON.stringify({ errors: result.errors, notices: result.notices, warnings: result.warnings }));
console.log(JSON.stringify({ validator: result.summary, vendorPatch: "verified" }));
console.log(JSON.stringify({ ok: true, browser: "firefox", version: pkg.version }));
