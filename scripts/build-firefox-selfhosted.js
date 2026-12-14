#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import yazl from "yazl";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "dist-extension");
const extensionDir = path.join(root, "extension-firefox");
const GITHUB_ID = "codex-for-firefox-github@showhoo.com";
const REPO = "showhoo/codex-for-firefox";
const UPDATE_URL = `https://github.com/${REPO}/releases/latest/download/updates.json`;

function sha256File(filePath) {
  return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function writeUpdatesJson({ addonId, version, strictMinVersion, xpiPath }) {
  const hash = sha256File(xpiPath);
  const payload = {
    addons: {
      [addonId]: {
        updates: [
          {
            version,
            update_link: `https://github.com/${REPO}/releases/download/v${version}/${path.basename(xpiPath)}`,
            update_hash: `sha256:${hash}`,
            applications: {
              gecko: {
                strict_min_version: strictMinVersion,
              },
            },
          },
        ],
      },
    },
  };
  const updatesPath = path.join(outDir, "updates.json");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(updatesPath, JSON.stringify(payload, null, 2) + "\n", "utf8");
  return { updatesPath, sha256: hash };
}

function lintSelfHosted(xpiPath, { allowAlreadySigned = false } = {}) {
  const linter = path.join(root, "node_modules/addons-linter/bin/addons-linter");
  const raw = execFileSync(process.execPath, [linter, xpiPath, "--self-hosted", "--output", "json"], {
    cwd: root,
    encoding: "utf8",
  });
  const result = JSON.parse(raw);
  const warnings = allowAlreadySigned
    ? (result.warnings ?? []).filter((warning) => warning.code !== "ALREADY_SIGNED")
    : (result.warnings ?? []);
  if (result.errors?.length || warnings.length || result.notices?.length) {
    throw new Error(`addons-linter self-hosted check failed: ${JSON.stringify(result.summary)}`);
  }
  return result.summary;
}

const signedArgIndex = process.argv.indexOf("--signed-xpi");
if (signedArgIndex !== -1) {
  const signedInput = process.argv[signedArgIndex + 1];
  if (!signedInput) throw new Error("Missing path after --signed-xpi");
  const signedPath = path.resolve(signedInput);
  if (!fs.existsSync(signedPath)) throw new Error(`Signed XPI not found: ${signedPath}`);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const baseManifest = fs.existsSync(path.join(extensionDir, "manifest.json"))
    ? JSON.parse(fs.readFileSync(path.join(extensionDir, "manifest.json"), "utf8"))
    : {};
  const strictMinVersion = baseManifest?.browser_specific_settings?.gecko?.strict_min_version ?? "142.0";
  const summary = lintSelfHosted(signedPath, { allowAlreadySigned: true });
  const { updatesPath, sha256 } = writeUpdatesJson({
    addonId: GITHUB_ID,
    version: pkg.version,
    strictMinVersion,
    xpiPath: signedPath,
  });
  console.log(JSON.stringify({ ok: true, mode: "signed-refresh", version: pkg.version, xpi: signedPath, sha256, updatesJson: updatesPath, lint: summary }, null, 2));
  process.exit(0);
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const manifestPath = path.join(extensionDir, "manifest.json");
const baseManifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
if (baseManifest.version !== pkg.version) {
  throw new Error(`Extension manifest version ${baseManifest.version} must match package version ${pkg.version}`);
}

const strictMinVersion = baseManifest?.browser_specific_settings?.gecko?.strict_min_version ?? "142.0";
const githubManifest = structuredClone(baseManifest);
githubManifest.browser_specific_settings = githubManifest.browser_specific_settings ?? {};
githubManifest.browser_specific_settings.gecko = {
  ...(githubManifest.browser_specific_settings.gecko ?? {}),
  id: GITHUB_ID,
  update_url: UPDATE_URL,
};
const manifestBuffer = Buffer.from(JSON.stringify(githubManifest), "utf8");

fs.mkdirSync(outDir, { recursive: true });
const outXpi = path.join(outDir, `codex-for-firefox-${pkg.version}-firefox-github.xpi`);
if (fs.existsSync(outXpi)) fs.rmSync(outXpi);

const zip = new yazl.ZipFile();
const entries = [];
const archiveOptions = { mtime: new Date("2026-01-01T00:00:00Z"), mode: 0o100644 };

function collect(dir, prefix) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, "en"))) {
    if (entry.name === ".DS_Store" || entry.name === "node_modules" || entry.name === ".git") continue;
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collect(absolute, relative);
    } else if (relative === "manifest.json") {
      entries.push(relative);
      zip.addBuffer(manifestBuffer, relative, archiveOptions);
    } else {
      entries.push(relative);
      zip.addFile(absolute, relative, archiveOptions);
    }
  }
}

collect(extensionDir, "");

await new Promise((resolve, reject) => {
  const output = fs.createWriteStream(outXpi);
  output.on("error", reject);
  zip.outputStream.on("error", reject);
  zip.outputStream.pipe(output).on("close", resolve);
  zip.end();
});

const summary = lintSelfHosted(outXpi);
const { updatesPath, sha256 } = writeUpdatesJson({
  addonId: GITHUB_ID,
  version: pkg.version,
  strictMinVersion,
  xpiPath: outXpi,
});

console.log(JSON.stringify({
  ok: true,
  version: pkg.version,
  xpi: path.relative(root, outXpi),
  size: fs.statSync(outXpi).size,
  sha256,
  files: entries.length,
  updatesJson: path.relative(root, updatesPath),
  lint: summary,
}, null, 2));
