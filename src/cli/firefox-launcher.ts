import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_FIREFOX_REMOTE_PORT } from "../../native-host/src/firefox/discovery.ts";
import type { FileChange } from "../management/transaction.ts";
import { executableCandidates, installedBrowsers } from "./browsers.ts";

export interface FirefoxLauncherPlan {
  browser: "firefox" | "librewolf";
  executablePath: string;
  port: number;
  launcherPath: string;
  changes: FileChange[];
}

export function planFirefoxLauncher(targetDir: string, port = DEFAULT_FIREFOX_REMOTE_PORT): FirefoxLauncherPlan | null {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error("Choose a loopback port between 1024 and 65535");
  }
  const installed = installedBrowsers();
  const browser: "firefox" | "librewolf" | null = installed.includes("firefox")
    ? "firefox"
    : installed.includes("librewolf")
      ? "librewolf"
      : null;
  if (!browser) return null;
  const executablePath = executableCandidates(browser).find(candidate => fs.existsSync(candidate));
  if (!executablePath) return null;

  let fileName = "launch-firefox.sh";
  let content = `#!/usr/bin/env sh\nexec "${executablePath}" --remote-debugging-port ${port} "$@"\n`;
  if (process.platform === "win32") {
    fileName = "launch-firefox.cmd";
    content = `@echo off\r\nstart "" "${executablePath}" --remote-debugging-port ${port} %*\r\n`;
  } else if (process.platform === "darwin") {
    fileName = "launch-firefox.command";
    const appMatch = executablePath.match(/^(.*?\.app)(?:\/|$)/);
    const appTarget = appMatch?.[1] ?? executablePath;
    content = `#!/usr/bin/env sh\nexec open -a "${appTarget}" --args --remote-debugging-port ${port}\n`;
  }

  const launcherPath = path.join(targetDir, fileName);
  const before = fs.existsSync(launcherPath) ? fs.readFileSync(launcherPath, "utf8") : null;
  return {
    browser,
    executablePath,
    port,
    launcherPath,
    changes: [{ filePath: launcherPath, before, after: content }],
  };
}

export function installFirefoxShortcut(plan: FirefoxLauncherPlan): { shortcutPath?: string; warning?: string } {
  try {
    if (process.platform === "win32") {
      const appData = process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming");
      const label = plan.browser === "librewolf" ? "LibreWolf (Codex Automation).lnk" : "Firefox (Codex Automation).lnk";
      const shortcutPath = path.join(appData, "Microsoft", "Windows", "Start Menu", "Programs", "Codex for Firefox", label);
      fs.mkdirSync(path.dirname(shortcutPath), { recursive: true });
      const script = [
        "$ws = New-Object -ComObject WScript.Shell;",
        "$sc = $ws.CreateShortcut($env:CODEX_SHORTCUT_PATH);",
        "$sc.TargetPath = $env:CODEX_SHORTCUT_TARGET;",
        "$sc.Arguments = $env:CODEX_SHORTCUT_ARGS;",
        "$sc.IconLocation = \"$($env:CODEX_SHORTCUT_TARGET),0\";",
        "$sc.Save()",
      ].join(" ");
      execFileSync("powershell", ["-NoProfile", "-Command", script], {
        env: {
          ...process.env,
          CODEX_SHORTCUT_PATH: shortcutPath,
          CODEX_SHORTCUT_TARGET: plan.executablePath,
          CODEX_SHORTCUT_ARGS: `--remote-debugging-port ${plan.port}`,
        },
        timeout: 5000,
        windowsHide: true,
        stdio: "ignore",
      });
      return { shortcutPath };
    }

    if (fs.existsSync(plan.launcherPath)) fs.chmodSync(plan.launcherPath, 0o755);
    if (process.platform === "linux") {
      const appsDir = path.join(process.env.XDG_DATA_HOME ?? path.join(os.homedir(), ".local", "share"), "applications");
      fs.mkdirSync(appsDir, { recursive: true });
      const desktopPath = path.join(appsDir, "codex-firefox.desktop");
      const name = plan.browser === "librewolf" ? "LibreWolf (Codex Automation)" : "Firefox (Codex Automation)";
      fs.writeFileSync(desktopPath, `[Desktop Entry]\nType=Application\nName=${name}\nExec="${plan.executablePath}" --remote-debugging-port ${plan.port} %u\nTerminal=false\nCategories=Network;WebBrowser;\n`, "utf8");
      return { shortcutPath: desktopPath };
    }
    return {};
  } catch (error) {
    return { warning: `Could not create Firefox automation shortcut: ${error instanceof Error ? error.message : String(error)}` };
  }
}
