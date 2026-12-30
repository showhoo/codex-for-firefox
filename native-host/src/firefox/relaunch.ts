import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_FIREFOX_REMOTE_PORT, findRunningFirefoxMainPids, inspectParentFirefoxProcess } from "./discovery.ts";

function findOnPath(command: string): string | null {
  try {
    const tool = process.platform === "win32" ? "where" : "which";
    const out = execFileSync(tool, [command], { encoding: "utf8", timeout: 1500, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    const first = out.split(/\r?\n/).map(line => line.trim()).find(line => line.length > 0 && fs.existsSync(line));
    return first ?? null;
  } catch {
    return null;
  }
}

export function findFirefoxExecutable(browserName = "Firefox", parentExecutablePath?: string | null): string | null {
  const librewolf = /LibreWolf/i.test(browserName);
  const envOverride = librewolf ? process.env.CODEX_FIREFOX_LIBREWOLF_EXECUTABLE : process.env.CODEX_FIREFOX_FIREFOX_EXECUTABLE;
  if (envOverride && fs.existsSync(envOverride)) return path.resolve(envOverride);

  const parentExe = parentExecutablePath !== undefined ? parentExecutablePath : inspectParentFirefoxProcess()?.executablePath;
  if (parentExe && fs.existsSync(parentExe)) return parentExe;

  const candidates: string[] = [];
  if (process.platform === "win32") {
    const rel = librewolf ? "LibreWolf\\librewolf.exe" : "Mozilla Firefox\\firefox.exe";
    for (const root of [process.env.LOCALAPPDATA, process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"]]) {
      if (root) candidates.push(path.join(root, rel));
    }
  } else if (process.platform === "darwin") {
    const appRel = librewolf ? "LibreWolf.app/Contents/MacOS/librewolf" : "Firefox.app/Contents/MacOS/firefox";
    for (const root of ["/Applications", "/System/Applications", path.join(os.homedir(), "Applications")]) {
      candidates.push(path.join(root, appRel));
    }
  } else {
    candidates.push(...(librewolf ? ["/usr/bin/librewolf", "/usr/local/bin/librewolf"] : ["/usr/bin/firefox", "/usr/local/bin/firefox"]));
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return findOnPath(librewolf ? "librewolf" : "firefox");
}

export function buildWindowsDetachedWmiCommand(execPath: string, scriptPath: string): string {
  const quoteArg = (value: string) => `"${value.replaceAll('"', '\\"')}"`;
  const psLiteral = (value: string) => `'${value.replaceAll("'", "''")}'`;
  const cmdLine = `${quoteArg(execPath)} ${quoteArg(scriptPath)}`;
  return [
    "$sc = Get-CimClass -Namespace root/cimv2 -ClassName Win32_ProcessStartup",
    "$startup = New-CimInstance -CimClass $sc -ClientOnly -Property @{ ShowWindow = [uint16]0 }",
    `$res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = ${psLiteral(cmdLine)}; ProcessStartupInformation = $startup }`,
    "if ($res.ReturnValue -ne 0) { exit $res.ReturnValue }",
  ].join("; ");
}

export function buildHelperScriptContent(cfg: {
  pids: number[];
  executablePath: string;
  port: number;
  platform: NodeJS.Platform;
  appName: string;
}): string {
  return `const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const cfg = ${JSON.stringify(cfg)};
function alive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}
async function main() {
  try {
    const pids = Array.isArray(cfg.pids) ? cfg.pids.filter(p => Number.isInteger(p) && p > 0) : [];
    if (pids.length > 0) {
      if (cfg.platform === "darwin") {
        try { execFileSync("osascript", ["-e", 'tell application "' + cfg.appName + '" to quit'], { stdio: "ignore", timeout: 3000 }); } catch {}
      } else if (cfg.platform === "win32") {
        for (const pid of pids) {
          // Omit /T during graceful close: multi-process Firefox has headless children
          // that cannot receive WM_CLOSE, which causes "taskkill /T" to abort before closing the parent window.
          try { execFileSync("taskkill", ["/PID", String(pid)], { stdio: "ignore", windowsHide: true, timeout: 4000 }); }
          catch {
            try { execFileSync("powershell", ["-NoProfile", "-Command", "$p = Get-Process -Id " + Number(pid) + " -ErrorAction SilentlyContinue; if ($p) { $p.CloseMainWindow() | Out-Null }"], { stdio: "ignore", windowsHide: true, timeout: 4000 }); } catch {}
          }
        }
      } else {
        for (const pid of pids) { try { process.kill(pid, "SIGTERM"); } catch {} }
      }
      const gracefulWaitMs = cfg.platform === "win32" ? 4000 : 10000;
      const deadline = Date.now() + gracefulWaitMs;
      while (Date.now() < deadline && pids.some(alive)) {
        await new Promise(resolve => setTimeout(resolve, 150));
      }
      if (cfg.platform === "win32" && pids.some(alive)) {
        for (const pid of pids) {
          if (alive(pid)) {
            try { execFileSync("taskkill", ["/F", "/T", "/PID", String(pid)], { stdio: "ignore", windowsHide: true, timeout: 6000 }); } catch {}
          }
          if (alive(pid)) {
            try { process.kill(pid, "SIGKILL"); } catch {}
          }
        }
        const forceDeadline = Date.now() + 4000;
        while (Date.now() < forceDeadline && pids.some(alive)) {
          await new Promise(resolve => setTimeout(resolve, 150));
        }
      }
      if (cfg.platform === "win32") {
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
    const child = spawn(cfg.executablePath, ["--remote-debugging-port", String(cfg.port)], {
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    child.unref();
  } finally {
    try { fs.unlinkSync(__filename); } catch {}
  }
}
main().catch(() => process.exit(1));
`;
}

export function relaunchFirefoxWithRemoteDebugging(options: { port?: number; browserName?: string; parentPid?: number | null } = {}) {
  const port = options.port ?? DEFAULT_FIREFOX_REMOTE_PORT;
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error("Choose a loopback port between 1024 and 65535");
  }
  const browserName = options.browserName ?? "Firefox";
  const parent = options.parentPid === undefined ? inspectParentFirefoxProcess() : null;
  const executablePath = findFirefoxExecutable(browserName, options.parentPid === undefined ? (parent?.executablePath ?? null) : undefined);
  if (!executablePath) {
    throw new Error(`Could not locate ${browserName} executable on this system`);
  }
  const pids = options.parentPid !== undefined
    ? (options.parentPid ? [options.parentPid] : [])
    : (parent?.pid ? [parent.pid] : findRunningFirefoxMainPids(browserName, { bypassCache: true }));
  const appName = /LibreWolf/i.test(browserName) ? "LibreWolf" : "Firefox";
  const scriptPath = path.join(os.tmpdir(), `codex-firefox-relaunch-${randomUUID()}.cjs`);
  fs.writeFileSync(scriptPath, buildHelperScriptContent({ pids, executablePath, port, platform: process.platform, appName }), "utf8");

  let launchedViaWmi = false;
  if (process.platform === "win32") {
    try {
      const wmiCmd = buildWindowsDetachedWmiCommand(process.execPath, scriptPath);
      execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", wmiCmd], {
        stdio: "ignore",
        windowsHide: true,
        timeout: 8000,
      });
      launchedViaWmi = true;
    } catch {
      launchedViaWmi = false;
    }
  }
  if (!launchedViaWmi) {
    const helper = spawn(process.execPath, [scriptPath], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    helper.unref();
  }
  return { relaunching: true, port, executablePath, parentPid: pids[0] ?? null, closedPids: pids };
}
