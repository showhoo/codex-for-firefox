import { spawn } from "node:child_process";
import fs from "node:fs";
import { firefoxConfigPath, validateEndpoint } from "../../native-host/src/firefox/backend.ts";
import { DEFAULT_BIDI_PROBE_TIMEOUT_MS, DEFAULT_FIREFOX_REMOTE_PORT, discoverFirefoxCandidatePorts, filterBidiPorts, isLoopbackPortReachable, persistFirefoxEndpoint } from "../../native-host/src/firefox/discovery.ts";
import { relaunchFirefoxWithRemoteDebugging } from "../../native-host/src/firefox/relaunch.ts";
import { applyTransaction, atomicWrite } from "../management/transaction.js";
import { readProfileRegistrations } from "../shared/profile-registry.ts";
import { record } from "../shared/values.ts";
import { installFirefoxShortcut, planFirefoxLauncher } from "./firefox-launcher.ts";
import { runtimeDir } from "./native-host.ts";

export async function firefoxHealth(profileId: string) {
  const autoPorts = await filterBidiPorts(discoverFirefoxCandidatePorts({ includeDefaults: false }), DEFAULT_BIDI_PROBE_TIMEOUT_MS);
  const autoDiscoveredPort = autoPorts[0] ?? null;
  const file = firefoxConfigPath(profileId);
  let endpoint: string | null = null;
  if (fs.existsSync(file)) {
    try { endpoint = validateEndpoint(record(JSON.parse(fs.readFileSync(file, "utf8")) as unknown).endpoint); }
    catch { endpoint = null; }
  }
  if (!endpoint) {
    return {
      profileId,
      configured: false,
      reachable: false,
      autoDiscoveredPort,
      instruction: autoDiscoveredPort !== null
        ? `Detected active Firefox remote debugging port ${autoDiscoveredPort}; it will auto-bind on first use, or run codex-for-firefox firefox auto.`
        : `Launch Firefox via codex-for-firefox firefox launch (or click Restart Firefox in the extension popup).`,
    };
  }
  const url = new URL(endpoint);
  const reachable = await isLoopbackPortReachable(Number(url.port), 1000);
  return {
    profileId,
    configured: true,
    endpoint,
    reachable,
    autoDiscoveredPort,
    identityVerified: false,
    instruction: reachable
      ? "The loopback port is reachable. Browser identity is verified by the extension tab bridge when automation attaches."
      : "Launch the selected Firefox/LibreWolf profile with the configured remote port. Check browser privacy settings if its Remote Agent is disabled. Do not restart a browser with active agent sessions.",
  };
}

export async function runFirefoxCommand(argv: string[]) {
  const at = (name: string): string | undefined => argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined;
  const subcommand = argv[0];
  const dryRun = argv.includes("--dry-run");
  const registeredFirefox = () => readProfileRegistrations().filter(item => /Firefox|LibreWolf/i.test(item.browserName ?? ""));

  if (subcommand === "status") {
    const profileId = at("--profile");
    if (profileId) return firefoxHealth(profileId);
    const profiles = await Promise.all(registeredFirefox().map(item => firefoxHealth(item.profileId)));
    const autoDiscoveredPorts = await filterBidiPorts(discoverFirefoxCandidatePorts(), DEFAULT_BIDI_PROBE_TIMEOUT_MS);
    return { profiles, autoDiscoveredPorts, ready: profiles.some(item => item.reachable || item.autoDiscoveredPort !== null) || autoDiscoveredPorts.length > 0 };
  }

  if (subcommand === "auto") {
    const reachable = await filterBidiPorts(discoverFirefoxCandidatePorts(), DEFAULT_BIDI_PROBE_TIMEOUT_MS);
    const port = reachable[0] ?? null;
    if (port === null) {
      return { ok: false, port: null, configured: [], instruction: "No reachable Firefox WebDriver BiDi port found. Launch Firefox via: codex-for-firefox firefox launch (or click Restart Firefox in the extension popup)." };
    }
    const endpoint = validateEndpoint(`ws://127.0.0.1:${port}/session`);
    const profiles = registeredFirefox();
    const configured = dryRun ? profiles.map(item => item.profileId) : profiles.map(item => { persistFirefoxEndpoint(item.profileId, endpoint); return item.profileId; });
    return { ok: true, dryRun, port, endpoint, configured };
  }

  if (subcommand === "launch") {
    const portRaw = at("--port");
    const port = portRaw === undefined ? DEFAULT_FIREFOX_REMOTE_PORT : Number(portRaw);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Choose a loopback port between 1024 and 65535");
    const plan = planFirefoxLauncher(runtimeDir(), port);
    if (!plan) throw new Error("Could not locate Firefox or LibreWolf executable on this system");
    if (!dryRun) {
      applyTransaction(plan.changes, false, () => { installFirefoxShortcut(plan); });
    }
    if (argv.includes("--restart")) {
      if (dryRun) return { relaunching: false, dryRun: true, port, browser: plan.browser, executablePath: plan.executablePath, launcherPath: plan.launcherPath };
      return relaunchFirefoxWithRemoteDebugging({ port, browserName: plan.browser === "librewolf" ? "LibreWolf" : "Firefox" });
    }
    if (!dryRun) {
      const child = spawn(plan.executablePath, ["--remote-debugging-port", String(port)], { detached: true, stdio: "ignore" });
      child.unref();
    }
    return { launched: !dryRun, dryRun, port, browser: plan.browser, executablePath: plan.executablePath, launcherPath: plan.launcherPath };
  }

  const profileId = at("--profile");
  if (!profileId) throw new Error("Choose a connected Firefox profile with --profile PROFILE_ID");
  if (subcommand !== "configure") throw new Error("Usage: firefox auto | firefox launch [--port PORT] [--restart] | firefox status [--profile PROFILE_ID] | firefox configure --profile PROFILE_ID --port PORT");
  const port = Number(at("--port"));
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Choose a loopback port between 1024 and 65535");
  const endpoint = validateEndpoint(`ws://127.0.0.1:${port}/session`);
  const profile = readProfileRegistrations().find(item => item.profileId === profileId);
  if (!profile) throw new Error("Connect the Firefox extension first, then copy its profile ID from Profiles");
  if (!/Firefox|LibreWolf/i.test(profile.browserName ?? "")) throw new Error("The selected profile is not registered by a Firefox-based browser");
  const file = firefoxConfigPath(profileId);
  if (!dryRun) atomicWrite(file, JSON.stringify({ endpoint }, null, 2) + "\n");
  return { profileId, endpoint, dryRun, launchArguments: ["--remote-debugging-port", String(port)], instruction: "Add these arguments when launching the selected profile. Configuration does not restart your browser. The extension verifies tab identity before attaching." };
}
