import { expect, test } from "bun:test";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { NativeRpc } from "../../extension-src/entrypoints/background/native-rpc.ts";
import { buildOneClickInstaller, detectPlatform } from "../../extension-src/setup-installer.ts";
import { createFirefoxHost, type FirefoxBackendLike } from "../../native-host/src/firefox/backend.ts";
import {
  DEFAULT_BIDI_PROBE_TIMEOUT_MS,
  discoverFirefoxFastPorts,
  extractRemoteDebuggingPort,
  filterBidiPorts,
  firefoxConfigPath,
  isWebDriverBidiPort,
  parseDevToolsActivePort,
  persistFirefoxEndpoint,
  readConfiguredEndpoint,
  readFirefoxDevToolsPorts,
  selectMainGeckoPids,
} from "../../native-host/src/firefox/discovery.ts";
import { buildHelperScriptContent, buildWindowsDetachedWmiCommand } from "../../native-host/src/firefox/relaunch.ts";
import { planFirefoxLauncher } from "../../src/cli/firefox-launcher.ts";
import { resolveExtensionIds } from "../../src/cli/native-host.ts";

function fakeBackend(attachImpl: FirefoxBackendLike["attach"]): FirefoxBackendLike {
  return {
    attach: attachImpl,
    detach: async () => ({}),
    command: async () => ({}),
    connect: async () => {},
    close: async () => {},
    downloadCapabilities: { started: true, completed: false },
  };
}

test("extractRemoteDebuggingPort parses flag variants, bare flags, and invalid inputs", () => {
  expect(extractRemoteDebuggingPort("firefox.exe --remote-debugging-port=9223")).toBe(9223);
  expect(extractRemoteDebuggingPort("firefox --remote-debugging-port 9333 -headless")).toBe(9333);
  expect(extractRemoteDebuggingPort("firefox -remote-debugging-port=9444")).toBe(9444);
  expect(extractRemoteDebuggingPort('firefox --remote-debugging-port "9555"')).toBe(9555);
  expect(extractRemoteDebuggingPort("firefox --remote-debugging-port")).toBe(9222);
  expect(extractRemoteDebuggingPort("firefox --remote-debugging-port -P default")).toBe(9222);
  expect(extractRemoteDebuggingPort("firefox --remote-debugging-port=80")).toBeNull();
  expect(extractRemoteDebuggingPort("firefox --remote-debugging-port 70000")).toBeNull();
  expect(extractRemoteDebuggingPort("firefox --remote-debugging-port=")).toBeNull();
  expect(extractRemoteDebuggingPort("firefox.exe")).toBeNull();
});

test("parseDevToolsActivePort and readFirefoxDevToolsPorts read active ports from profiles.ini", () => {
  expect(parseDevToolsActivePort("9223\n/devtools/browser/abc")).toBe(9223);
  expect(parseDevToolsActivePort("not-a-port")).toBeNull();

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fx-devtools-"));
  try {
    const relProfile = path.join(root, "Profiles", "alpha.default");
    const absProfile = path.join(root, "external-profile");
    fs.mkdirSync(relProfile, { recursive: true });
    fs.mkdirSync(absProfile, { recursive: true });
    fs.writeFileSync(path.join(relProfile, "DevToolsActivePort"), "9223\n/session\n");
    fs.writeFileSync(path.join(absProfile, "DevToolsActivePort"), "9229\n");
    fs.writeFileSync(
      path.join(root, "profiles.ini"),
      `[Profile0]\nName=default\nIsRelative=1\nPath=Profiles/alpha.default\n\n[Profile1]\nName=ext\nIsRelative=0\nPath=${absProfile}\n`,
    );
    expect(readFirefoxDevToolsPorts([root])).toEqual([9223, 9229]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("createFirefoxHost auto-discovers verified BiDi port when config is missing or stale", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fx-host-auto-"));
  const previousRuntime = process.env.CODEX_FIREFOX_RUNTIME_DIR;
  process.env.CODEX_FIREFOX_RUNTIME_DIR = root;
  const marker = "a".repeat(32);

  try {
    // Case 1: Missing config -> probes 9224 (wrong marker) and 9223 (verified) -> persists 9223.
    const host1 = createFirefoxHost({
      getProfile: () => ({ profileId: "auto-p1", browserName: "Firefox" }),
      onEvent: () => {},
      discoverPorts: () => [9224, 9223],
      probePorts: async ports => ports,
      inspectParent: () => null,
      createBackend: ({ endpoint }) => fakeBackend(async () => {
        if (endpoint.includes(":9224/")) throw new Error("Firefox tab/profile bridge could not be verified");
        return {};
      }),
    });
    await host1("firefox.attach", { tabId: 1, marker });
    expect(readConfiguredEndpoint("auto-p1")).toBe("ws://127.0.0.1:9223/session");

    // Case 2: Stale saved config (9225) -> fails -> falls back to 9226 and overwrites file.
    persistFirefoxEndpoint("auto-p2", "ws://127.0.0.1:9225/session");
    const host2 = createFirefoxHost({
      getProfile: () => ({ profileId: "auto-p2", browserName: "Firefox" }),
      onEvent: () => {},
      discoverPorts: () => [9225, 9226],
      probePorts: async ports => ports.filter(port => port === 9226),
      inspectParent: () => null,
      createBackend: ({ endpoint }) => fakeBackend(async () => {
        if (endpoint.includes(":9225/")) throw new Error("Firefox remote connection unavailable");
        return {};
      }),
    });
    await host2("firefox.attach", { tabId: 2, marker });
    expect(fs.existsSync(firefoxConfigPath("auto-p2"))).toBe(true);
    expect(readConfiguredEndpoint("auto-p2")).toBe("ws://127.0.0.1:9226/session");
  } finally {
    if (previousRuntime === undefined) delete process.env.CODEX_FIREFOX_RUNTIME_DIR;
    else process.env.CODEX_FIREFOX_RUNTIME_DIR = previousRuntime;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("createFirefoxHost reports launchRequired/ready in firefox.status and autoSyncProfile saves parent port", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fx-host-sync-"));
  const previousRuntime = process.env.CODEX_FIREFOX_RUNTIME_DIR;
  process.env.CODEX_FIREFOX_RUNTIME_DIR = root;

  try {
    const blockedHost = createFirefoxHost({
      getProfile: () => ({ profileId: "sync-p1", browserName: "Firefox" }),
      onEvent: () => {},
      discoverPorts: () => [9223, 9222],
      probePorts: async () => [],
      inspectParent: () => null,
    });
    const blockedStatus = await blockedHost("firefox.status", {});
    expect(blockedStatus).toMatchObject({ ready: false, configured: false, launchRequired: true, defaultPort: 9223 });

    const parentHost = createFirefoxHost({
      getProfile: () => ({ profileId: "sync-p2", browserName: "Firefox" }),
      onEvent: () => {},
      discoverPorts: () => [9333],
      probePorts: async ports => ports,
      inspectParent: () => ({ pid: 1234, executablePath: "firefox.exe", commandLine: "firefox.exe --remote-debugging-port 9333", port: 9333 }),
    });
    const syncResult = await parentHost.autoSyncProfile("sync-p2");
    expect(syncResult).toEqual({ synced: true, endpoint: "ws://127.0.0.1:9333/session" });
    expect(readConfiguredEndpoint("sync-p2")).toBe("ws://127.0.0.1:9333/session");
    const readyStatus = await parentHost("firefox.status", {});
    expect(readyStatus).toMatchObject({ ready: true, configured: true, launchRequired: false, detectedPort: 9333 });
  } finally {
    if (previousRuntime === undefined) delete process.env.CODEX_FIREFOX_RUNTIME_DIR;
    else process.env.CODEX_FIREFOX_RUNTIME_DIR = previousRuntime;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("planFirefoxLauncher plans idempotent launcher script without writing during planning", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fx-launcher-"));
  const previousExe = process.env.CODEX_FIREFOX_FIREFOX_EXECUTABLE;
  const fakeExe = path.join(root, process.platform === "win32" ? "firefox.exe" : "firefox");
  fs.writeFileSync(fakeExe, "stub");
  process.env.CODEX_FIREFOX_FIREFOX_EXECUTABLE = fakeExe;

  try {
    const plan = planFirefoxLauncher(path.join(root, "runtime"), 9223);
    expect(plan).not.toBeNull();
    expect(plan!.executablePath).toBe(fakeExe);
    expect(plan!.changes).toHaveLength(1);
    expect(plan!.changes[0]!.before).toBeNull();
    expect(plan!.changes[0]!.after).toContain("--remote-debugging-port 9223");
    if (process.platform === "win32") expect(plan!.changes[0]!.after).toContain("%*");
    expect(fs.existsSync(plan!.launcherPath)).toBe(false);
  } finally {
    if (previousExe === undefined) delete process.env.CODEX_FIREFOX_FIREFOX_EXECUTABLE;
    else process.env.CODEX_FIREFOX_FIREFOX_EXECUTABLE = previousExe;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("detectPlatform and buildOneClickInstaller emit platform-specific setup scripts", () => {
  expect(detectPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Win32")).toBe("windows");
  expect(detectPlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)", "MacIntel")).toBe("macos");
  expect(detectPlatform("Mozilla/5.0 (X11; Linux x86_64)", "Linux x86_64")).toBe("linux");

  const win = buildOneClickInstaller("windows");
  expect(win.filename).toBe("codex-for-firefox-setup.cmd");
  expect(win.content).toContain("\r\n");
  expect(win.content).toContain("setup --all");
  expect(win.content).toContain("firefox launch --restart --port 9223");

  const mac = buildOneClickInstaller("macos");
  expect(mac.filename).toBe("codex-for-firefox-setup.command");
  expect(mac.content.startsWith("#!/usr/bin/env sh\n")).toBe(true);

  const linux = buildOneClickInstaller("linux");
  expect(linux.filename).toBe("codex-for-firefox-setup.sh");
  expect(linux.content).toContain("setup --all");
});

test("NativeRpc settles to disconnected with exponential backoff when native host is missing", () => {
  let lastStatus: Record<string, unknown> = {};
  let disconnectListener: (() => void) | null = null;
  const fakeChrome = {
    runtime: {
      lastError: { message: "Specified native messaging host not found." },
      connectNative: () => ({
        onMessage: { addListener() {} },
        onDisconnect: { addListener(fn: () => void) { disconnectListener = fn; } },
        postMessage() {},
        disconnect() {},
      }),
    },
  };
  const rpc = new NativeRpc({
    chrome: fakeChrome as unknown as ConstructorParameters<typeof NativeRpc>[0]["chrome"],
    hostName: "com.codex.browser.plugin",
    timeoutMs: 1000,
    status(patch) { Object.assign(lastStatus, patch); },
    connected() {},
    disconnected() {},
  });
  rpc.connect();
  disconnectListener?.();
  expect(lastStatus.state).toBe("disconnected");
  expect(lastStatus.nextRetryMs).toBe(1000);
  rpc.reconnect();
  expect(lastStatus.state).toBe("connecting");
  disconnectListener?.();
  expect(lastStatus.state).toBe("disconnected");
});

test("isWebDriverBidiPort distinguishes WebDriver BiDi 101 upgrades from Chrome CDP or plain sockets", async () => {
  const bidiServer = net.createServer(socket => {
    socket.once("data", () => {
      socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n");
    });
  });
  const cdpServer = net.createServer(socket => {
    socket.once("data", () => {
      socket.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
    });
  });
  const bareServer = net.createServer(socket => socket.end());

  await new Promise<void>(resolve => bidiServer.listen(0, "127.0.0.1", resolve));
  await new Promise<void>(resolve => cdpServer.listen(0, "127.0.0.1", resolve));
  await new Promise<void>(resolve => bareServer.listen(0, "127.0.0.1", resolve));

  const bidiPort = (bidiServer.address() as net.AddressInfo).port;
  const cdpPort = (cdpServer.address() as net.AddressInfo).port;
  const barePort = (bareServer.address() as net.AddressInfo).port;
  try {
    expect(await isWebDriverBidiPort(bidiPort, 500)).toBe(true);
    expect(await isWebDriverBidiPort(cdpPort, 500)).toBe(false);
    expect(await isWebDriverBidiPort(barePort, 500)).toBe(false);
    expect(await filterBidiPorts([cdpPort, barePort, bidiPort], 500)).toEqual([bidiPort]);
  } finally {
    await Promise.all([
      new Promise<void>(resolve => bidiServer.close(() => resolve())),
      new Promise<void>(resolve => cdpServer.close(() => resolve())),
      new Promise<void>(resolve => bareServer.close(() => resolve())),
    ]);
  }
});

test("selectMainGeckoPids excludes content child processes and returns top-level browser PIDs", () => {
  const pids = selectMainGeckoPids([
    { pid: 100, ppid: 1, name: "firefox.exe", executablePath: "C:\\Firefox\\firefox.exe", commandLine: '"C:\\Firefox\\firefox.exe"' },
    { pid: 101, ppid: 100, name: "firefox.exe", executablePath: "C:\\Firefox\\firefox.exe", commandLine: '"C:\\Firefox\\firefox.exe" -contentproc -parentPid 100' },
    { pid: 102, ppid: 100, name: "firefox.exe", executablePath: "C:\\Firefox\\firefox.exe", commandLine: '"C:\\Firefox\\firefox.exe"' },
    { pid: 200, ppid: 1, name: "librewolf.exe", executablePath: "C:\\LW\\librewolf.exe", commandLine: '"C:\\LW\\librewolf.exe"' },
  ], "Firefox");
  expect(pids).toEqual([100]);
});

test("resolveExtensionIds authorizes both AMO Listed and GitHub Self-Hosted Firefox add-on IDs", () => {
  const resolved = resolveExtensionIds({ browser: "firefox" });
  expect(resolved.extensionIds).toContain("codex-for-firefox@showhoo.com");
  expect(resolved.extensionIds).toContain("codex-for-firefox-github@showhoo.com");
});

test("buildWindowsDetachedWmiCommand escapes paths and detaches via Win32_Process.Create", () => {
  const cmd = buildWindowsDetachedWmiCommand(
    "C:\\Program Files\\Bun\\bun.exe",
    "C:\\Users\\O'Connor\\AppData\\Local\\Temp\\relaunch.cjs",
  );
  expect(cmd).toContain("Get-CimClass -Namespace root/cimv2 -ClassName Win32_ProcessStartup");
  expect(cmd).toContain("New-CimInstance -CimClass $sc -ClientOnly");
  expect(cmd).toContain("ShowWindow = [uint16]0");
  expect(cmd).toContain("Invoke-CimMethod -ClassName Win32_Process -MethodName Create");
  expect(cmd).toContain('"C:\\Program Files\\Bun\\bun.exe" "C:\\Users\\O\'\'Connor\\AppData\\Local\\Temp\\relaunch.cjs"');
});

test("buildHelperScriptContent omits /T during graceful Windows close and escalates quickly to /F /T", () => {
  const script = buildHelperScriptContent({
    pids: [2020],
    executablePath: "C:\\Program Files\\Mozilla Firefox\\firefox.exe",
    port: 9223,
    platform: "win32",
    appName: "Firefox",
  });
  expect(script).toContain('execFileSync("taskkill", ["/PID", String(pid)]');
  expect(script).not.toContain('execFileSync("taskkill", ["/T", "/PID"');
  expect(script).toContain('execFileSync("taskkill", ["/F", "/T", "/PID", String(pid)]');
  expect(script).toContain('process.kill(pid, "SIGKILL")');
  expect(script).toContain('cfg.platform === "win32" ? 4000 : 10000');
});

test("firefox.status skips redundant process discovery when the configured BiDi port is already reachable", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fx-host-fast-"));
  const previousRuntime = process.env.CODEX_FIREFOX_RUNTIME_DIR;
  process.env.CODEX_FIREFOX_RUNTIME_DIR = root;
  let discoverCalls = 0;
  let inspectCalls = 0;
  try {
    persistFirefoxEndpoint("fast-p1", "ws://127.0.0.1:9223/session");
    const host = createFirefoxHost({
      getProfile: () => ({ profileId: "fast-p1", browserName: "Firefox" }),
      onEvent: () => {},
      discoverPorts: () => { discoverCalls++; return [9223, 9222]; },
      probePorts: async ports => ports.filter(port => port === 9223),
      inspectParent: () => { inspectCalls++; return null; },
    });
    const status = await host("firefox.status", {});
    expect(status).toMatchObject({ ready: true, configured: true, launchRequired: false, detectedPort: 9223 });
    expect(discoverCalls).toBe(0);
    expect(inspectCalls).toBe(0);
    expect(DEFAULT_BIDI_PROBE_TIMEOUT_MS).toBeGreaterThanOrEqual(1000);
    expect(discoverFirefoxFastPorts()).toContain(9223);
  } finally {
    if (previousRuntime === undefined) delete process.env.CODEX_FIREFOX_RUNTIME_DIR;
    else process.env.CODEX_FIREFOX_RUNTIME_DIR = previousRuntime;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
