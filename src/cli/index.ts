#!/usr/bin/env node
export { formatRuntimeStatus } from "./status-format.ts";

export async function main(argv = process.argv.slice(2)): Promise<void> {
  const command = argv[0] ?? "help";
  if (["version", "--version", "-v"].includes(command)) {
    const { packageInfo } = await import("./version.ts");
    console.log(JSON.stringify(packageInfo(), null, 2));
    return;
  }
  if (["help", "--help"].includes(command)) {
    console.log("Usage: codex-for-firefox <setup|manage|update|updates|harness|dev-extension|link|status|sync|install|configure|uninstall|doctor|verify|mcp|version>\n\nGet started: codex-for-firefox setup --all\nChoose an app: codex-for-firefox setup --targets codex\nPreview changes: codex-for-firefox setup --all --dry-run --json\nConnection checks: codex-for-firefox doctor\nReconnect browser tools: codex-for-firefox harness reconnect <codex|opencode|dsh|claude-code|claude-desktop>\nInstall production updates: codex-for-firefox updates install\nRefresh an unpacked build: codex-for-firefox dev-extension --help\nMore setup options: codex-for-firefox setup --help");
    return;
  }
  await (await import("./commands.ts")).dispatchCommand(argv);
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("src/cli/index.ts") || process.argv[1]?.endsWith("src/cli/index.js") || process.argv[1]?.endsWith("dist\\cli\\index.js") || process.argv[1]?.endsWith("dist/cli/index.js")) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
