import { runtimeSetupCommand } from "./runtime-update.ts";

export type InstallerPlatform = "windows" | "macos" | "linux";

const LAUNCH_RESTART_ARGS = "firefox launch --restart --port 9223";

export function detectPlatform(
  userAgent = globalThis.navigator?.userAgent ?? "",
  platform = globalThis.navigator?.platform ?? "",
): InstallerPlatform {
  const hint = `${platform} ${userAgent}`;
  if (/win/i.test(hint)) return "windows";
  if (/mac|darwin/i.test(hint)) return "macos";
  return "linux";
}

export function buildOneClickInstaller(os: InstallerPlatform = detectPlatform()): {
  os: InstallerPlatform;
  filename: string;
  mimeType: string;
  content: string;
} {
  const pkgSpec = runtimeSetupCommand.split(/\s+/).find(token => token.startsWith("codex-for-firefox")) ?? "codex-for-firefox@latest";
  if (os === "windows") {
    const lines = [
      "@echo off",
      "setlocal EnableExtensions",
      "title Codex for Firefox - Setup",
      "echo.",
      "echo === Codex for Firefox One-Click Setup ===",
      "echo.",
      'set "RUNNER="',
      'where npx >nul 2>nul && set "RUNNER=npx -y"',
      'if not defined RUNNER (where bunx >nul 2>nul && set "RUNNER=bunx")',
      "if not defined RUNNER (",
      "  echo [Error] Node.js (npx^) or Bun (bunx^) is required first.",
      "  echo Opening https://nodejs.org/ ...",
      '  start "" "https://nodejs.org/"',
      "  pause",
      "  exit /b 1",
      ")",
      "echo [1/2] Registering Firefox Native Host and AI agents...",
      `call %RUNNER% ${pkgSpec} setup --all`,
      "if errorlevel 1 (",
      "  echo.",
      `  echo [Error] Setup failed. Try manually: ${runtimeSetupCommand}`,
      "  pause",
      "  exit /b 1",
      ")",
      "echo.",
      "echo [2/2] Enabling Firefox remote debugging...",
      `call %RUNNER% ${pkgSpec} ${LAUNCH_RESTART_ARGS}`,
      "if errorlevel 1 (",
      '  if exist "%LOCALAPPDATA%\\CodexFirefox\\browser\\launch-firefox.cmd" (',
      '    call "%LOCALAPPDATA%\\CodexFirefox\\browser\\launch-firefox.cmd"',
      "  ) else (",
      "    echo Note: Launch Firefox with --remote-debugging-port 9223 or click Restart in popup.",
      "  )",
      ")",
      "echo.",
      "echo Setup complete! Reopen Codex / your AI client and Firefox.",
      "timeout /t 4 >nul",
      "",
    ];
    return { os, filename: "codex-for-firefox-setup.cmd", mimeType: "text/plain;charset=utf-8", content: lines.join("\r\n") };
  }

  const lines = [
    "#!/usr/bin/env sh",
    "set -e",
    'echo ""',
    'echo "=== Codex for Firefox One-Click Setup ==="',
    'echo ""',
    "if command -v npx >/dev/null 2>&1; then",
    '  RUNNER="npx -y"',
    "elif command -v bunx >/dev/null 2>&1; then",
    '  RUNNER="bunx"',
    "else",
    '  echo "Node.js (npx) or Bun (bunx) is required: https://nodejs.org/"',
    "  exit 1",
    "fi",
    'echo "[1/2] Registering Firefox Native Host and AI agents..."',
    `$RUNNER ${pkgSpec} setup --all`,
    'echo "[2/2] Enabling Firefox remote debugging..."',
    `$RUNNER ${pkgSpec} ${LAUNCH_RESTART_ARGS} >/dev/null 2>&1 || true`,
    'echo "Setup complete! Reopen Codex / your AI client and Firefox."',
    "",
  ];
  return {
    os,
    filename: os === "macos" ? "codex-for-firefox-setup.command" : "codex-for-firefox-setup.sh",
    mimeType: "text/plain;charset=utf-8",
    content: lines.join("\n"),
  };
}

export function downloadOneClickInstaller(os: InstallerPlatform = detectPlatform()): { os: InstallerPlatform; filename: string } {
  const installer = buildOneClickInstaller(os);
  const url = URL.createObjectURL(new Blob([installer.content], { type: installer.mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = installer.filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  return { os: installer.os, filename: installer.filename };
}
