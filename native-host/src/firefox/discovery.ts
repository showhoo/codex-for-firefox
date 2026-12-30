import { execFile, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

export const DEFAULT_FIREFOX_REMOTE_PORT = 9223;
export const FALLBACK_FIREFOX_PORTS = [9223, 9222] as const;
export const DEFAULT_BIDI_PROBE_TIMEOUT_MS = 1200;

export interface ParentFirefoxProcess {
  pid: number;
  executablePath: string | null;
  commandLine: string;
  port: number | null;
}

export interface RawProcessEntry {
  pid: number;
  ppid: number;
  name: string;
  executablePath: string | null;
  commandLine: string;
}

const PROCESS_CACHE_TTL_MS = 15000;
const WIN_PROCESS_LIST_CMD = "Get-CimInstance Win32_Process -Filter \"Name='firefox.exe' OR Name='librewolf.exe' OR Name='cmd.exe' OR Name='node.exe' OR Name='bun.exe'\" | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,CommandLine | ConvertTo-Json -Compress";
let processCache: { at: number; entries: RawProcessEntry[] } | null = null;
let inFlightProcessScan: Promise<RawProcessEntry[]> | null = null;

function parseValidPort(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw.trim())) return null;
  const port = Number(raw.trim());
  return Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : null;
}

function firefoxRuntimeBaseDir(): string {
  return process.env.CODEX_FIREFOX_RUNTIME_DIR ?? (process.platform === "win32"
    ? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"), "CodexFirefox", "browser")
    : path.join(os.homedir(), ".config", "codexfirefox", "browser"));
}

export function firefoxConfigPath(profileId: string): string {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(profileId ?? "")) throw new Error("Invalid Firefox profile ID");
  return path.join(firefoxRuntimeBaseDir(), "firefox", `${profileId}.json`);
}

function firefoxSessionStatePath(endpoint: string): string {
  const url = new URL(validateEndpoint(endpoint));
  return path.join(firefoxRuntimeBaseDir(), "firefox", `session-${url.port}.json`);
}

export function readPersistedBidiSessionId(endpoint: string): string | null {
  try {
    const file = firefoxSessionStatePath(endpoint);
    if (!fs.existsSync(file)) return null;
    const data = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
    if (!data || typeof data !== "object" || !("sessionId" in data)) return null;
    const id = (data as { sessionId?: unknown }).sessionId;
    return typeof id === "string" && /^[a-zA-Z0-9_-]{8,128}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function writePersistedBidiSessionId(endpoint: string, sessionId: string | null): void {
  try {
    const file = firefoxSessionStatePath(endpoint);
    if (sessionId === null) {
      fs.rmSync(file, { force: true });
      return;
    }
    if (!/^[a-zA-Z0-9_-]{8,128}$/.test(sessionId)) return;
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temp, `${JSON.stringify({ endpoint: validateEndpoint(endpoint), sessionId, updatedAt: new Date().toISOString() }, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
      fs.renameSync(temp, file);
    } catch {
      try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch { /* ignore cleanup error */ }
    }
  } catch {
    /* Best-effort session tracking must never break automation. */
  }
}

export function validateEndpoint(value: unknown): string {
  if (typeof value !== "string") throw new TypeError("Expected Firefox endpoint");
  const url = new URL(value);
  if (url.protocol !== "ws:" || url.hostname !== "127.0.0.1" || !url.port || url.username || url.password || url.pathname !== "/session" || url.search || url.hash) {
    throw new Error("Firefox endpoint must be ws://127.0.0.1:PORT/session");
  }
  return url.href;
}

export function readConfiguredEndpoint(profileId: string): string | null {
  try {
    const file = firefoxConfigPath(profileId);
    if (!fs.existsSync(file)) return null;
    const data = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
    if (!data || typeof data !== "object" || !("endpoint" in data)) return null;
    return validateEndpoint((data as { endpoint?: unknown }).endpoint);
  } catch {
    return null;
  }
}

export function persistFirefoxEndpoint(profileId: string, endpoint: string): string {
  const valid = validateEndpoint(endpoint);
  const file = firefoxConfigPath(profileId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, `${JSON.stringify({ endpoint: valid }, null, 2)}\n`, "utf8");
    fs.renameSync(temp, file);
  } catch (error) {
    try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch { /* ignore cleanup error */ }
    throw error;
  }
  return file;
}

export function extractRemoteDebuggingPort(commandLine: string): number | null {
  const match = commandLine.match(/(?:^|\s)--?remote-debugging-port(?:=(\S*)|\s+(\S+))?/i);
  if (!match) return null;
  const raw = (match[1] ?? match[2])?.replace(/^["']|["']$/g, "");
  if (!raw || raw.startsWith("-")) return match[1] !== undefined ? null : 9222;
  return parseValidPort(raw);
}

export function parseDevToolsActivePort(content: string): number | null {
  const firstLine = content.split(/\r?\n/, 1)[0]?.trim();
  return parseValidPort(firstLine);
}

export function firefoxUserDataRoots(): string[] {
  const roots: string[] = [];
  const pushUnique = (dir: string | null | undefined) => {
    if (!dir) return;
    const resolved = path.resolve(dir);
    if (!roots.includes(resolved)) roots.push(resolved);
  };
  pushUnique(process.env.CODEX_FIREFOX_FIREFOX_USER_DATA_DIR);
  pushUnique(process.env.CODEX_FIREFOX_LIBREWOLF_USER_DATA_DIR);
  if (process.platform === "win32") {
    const appData = process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming");
    pushUnique(path.join(appData, "Mozilla", "Firefox"));
    pushUnique(path.join(appData, "librewolf"));
  } else if (process.platform === "darwin") {
    pushUnique(path.join(os.homedir(), "Library", "Application Support", "Firefox"));
    pushUnique(path.join(os.homedir(), "Library", "Application Support", "librewolf"));
  } else {
    pushUnique(path.join(os.homedir(), ".mozilla", "firefox"));
    pushUnique(path.join(os.homedir(), ".librewolf"));
  }
  return roots;
}

export function readFirefoxDevToolsPorts(roots = firefoxUserDataRoots()): number[] {
  const ports = new Set<number>();
  for (const root of roots) {
    const iniPath = path.join(root, "profiles.ini");
    if (!fs.existsSync(iniPath)) continue;
    try {
      const sections = fs.readFileSync(iniPath, "utf8").split(/(?=^\[)/m);
      for (const section of sections) {
        if (!/^\[Profile\d+\]/.test(section)) continue;
        let rel = "1", rawPath = "";
        for (const line of section.split(/\r?\n/)) {
          const eq = line.indexOf("=");
          if (eq <= 0) continue;
          const key = line.slice(0, eq).trim(), val = line.slice(eq + 1).trim();
          if (key === "IsRelative") rel = val;
          if (key === "Path") rawPath = val;
        }
        if (!rawPath) continue;
        const profileDir = rel === "0" ? path.resolve(rawPath) : path.resolve(root, rawPath);
        const portFile = path.join(profileDir, "DevToolsActivePort");
        if (!fs.existsSync(portFile)) continue;
        const port = parseDevToolsActivePort(fs.readFileSync(portFile, "utf8"));
        if (port !== null) ports.add(port);
      }
    } catch { /* ignore unreadable profiles */ }
  }
  return [...ports];
}

function parseWindowsProcessJson(out: string): RawProcessEntry[] {
  const trimmed = out.trim();
  if (!trimmed) return [];
  const parsed = JSON.parse(trimmed) as unknown;
  const rows = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" ? [parsed] : [];
  return rows.flatMap(item => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const pid = Number(row.ProcessId), ppid = Number(row.ParentProcessId);
    if (!Number.isInteger(pid) || pid <= 0) return [];
    return [{
      pid,
      ppid: Number.isInteger(ppid) ? ppid : 0,
      name: typeof row.Name === "string" ? row.Name : "",
      executablePath: typeof row.ExecutablePath === "string" ? row.ExecutablePath : null,
      commandLine: typeof row.CommandLine === "string" ? row.CommandLine : "",
    }];
  });
}

function readUnixProcessEntries(): RawProcessEntry[] {
  if (process.platform === "linux") {
    const entries: RawProcessEntry[] = [];
    for (const name of fs.readdirSync("/proc")) {
      if (!/^\d+$/.test(name)) continue;
      const pid = Number(name);
      try {
        const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
        const endName = stat.lastIndexOf(")");
        const ppid = endName > 0 ? Number(stat.slice(endName + 2).trim().split(/\s+/)[1]) : 0;
        const cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0+/g, " ").trim();
        let exe: string | null = null;
        try { exe = fs.readlinkSync(`/proc/${pid}/exe`); } catch { /* permission denied */ }
        entries.push({ pid, ppid: Number.isInteger(ppid) ? ppid : 0, name: exe ? path.basename(exe) : "", executablePath: exe, commandLine: cmdline });
      } catch { /* process exited */ }
    }
    return entries;
  }
  const out = execFileSync("ps", ["-axo", "pid=,ppid=,args="], { encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"] });
  return out.split(/\r?\n/).flatMap(line => {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);
    if (!m) return [];
    const pid = Number(m[1]), ppid = Number(m[2]), cmd = m[3] ?? "";
    const token = cmd.split(/\s+/)[0] ?? "";
    return [{ pid, ppid, name: path.basename(token), executablePath: fs.existsSync(token) ? token : null, commandLine: cmd }];
  });
}

export function warmProcessEntriesCache(options: { bypassCache?: boolean } = {}): Promise<RawProcessEntry[]> {
  if (!options.bypassCache && processCache && Date.now() - processCache.at < PROCESS_CACHE_TTL_MS) {
    return Promise.resolve(processCache.entries);
  }
  if (process.platform !== "win32") return Promise.resolve(listProcessEntries(options));
  if (inFlightProcessScan) return inFlightProcessScan;
  inFlightProcessScan = new Promise<RawProcessEntry[]>(resolve => {
    execFile("powershell", ["-NoProfile", "-Command", WIN_PROCESS_LIST_CMD], { encoding: "utf8", timeout: 5000, windowsHide: true }, (error, stdout) => {
      inFlightProcessScan = null;
      if (error) { resolve(processCache?.entries ?? []); return; }
      try {
        const entries = parseWindowsProcessJson(stdout);
        processCache = { at: Date.now(), entries };
        resolve(entries);
      } catch {
        resolve(processCache?.entries ?? []);
      }
    });
  });
  return inFlightProcessScan;
}

function listProcessEntries(options: { bypassCache?: boolean } = {}): RawProcessEntry[] {
  if (!options.bypassCache && processCache && Date.now() - processCache.at < PROCESS_CACHE_TTL_MS) return processCache.entries;
  try {
    const entries = process.platform === "win32"
      ? parseWindowsProcessJson(execFileSync("powershell", ["-NoProfile", "-Command", WIN_PROCESS_LIST_CMD], { encoding: "utf8", timeout: 5000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }))
      : readUnixProcessEntries();
    processCache = { at: Date.now(), entries };
    return entries;
  } catch {
    // Never poison the cache with an empty list on transient subprocess failure or timeout.
    return [];
  }
}

const isGeckoProcess = (entry: RawProcessEntry) => /^(firefox|librewolf)(?:\.exe)?$/i.test(entry.name) || /(?:^|[/\\])(firefox|librewolf)(?:\.exe)?(?:\s|$)/i.test(entry.commandLine);

export function selectMainGeckoPids(entries: RawProcessEntry[], browserName = "Firefox"): number[] {
  const target = /LibreWolf/i.test(browserName) ? "librewolf" : "firefox";
  const matchesTarget = (entry: RawProcessEntry) => {
    const first = entry.commandLine.match(/^"([^"]+)"/)?.[1] ?? entry.commandLine.match(/^(\S+)/)?.[1] ?? "";
    const re = new RegExp(`(?:^|[/\\\\])${target}(?:\\.exe)?$`, "i");
    return new RegExp(`^${target}(?:\\.exe)?$`, "i").test(entry.name) || re.test(first);
  };
  const matching = entries.filter(matchesTarget);
  const matchingPids = new Set(matching.map(entry => entry.pid));
  const mainPids: number[] = [];
  for (const entry of matching) {
    if (/(?:^|\s)-(?:contentproc|parentPid)(?:\s|=|$)/i.test(entry.commandLine)) continue;
    if (matchingPids.has(entry.ppid)) continue;
    if (!mainPids.includes(entry.pid)) mainPids.push(entry.pid);
  }
  return mainPids;
}

export function findRunningFirefoxMainPids(browserName = "Firefox", options: { bypassCache?: boolean } = {}): number[] {
  return selectMainGeckoPids(listProcessEntries(options), browserName);
}

export function inspectParentFirefoxProcess(options: { bypassCache?: boolean } = {}): ParentFirefoxProcess | null {
  const byPid = new Map(listProcessEntries(options).map(entry => [entry.pid, entry]));
  let current = byPid.get(process.pid);
  for (let hop = 0; hop < 8 && current && current.ppid > 0; hop++) {
    const parent = byPid.get(current.ppid);
    if (!parent) break;
    if (isGeckoProcess(parent)) {
      return {
        pid: parent.pid,
        executablePath: parent.executablePath,
        commandLine: parent.commandLine,
        port: extractRemoteDebuggingPort(parent.commandLine),
      };
    }
    current = parent;
  }
  return null;
}

export function discoverRunningFirefoxPorts(): number[] {
  const ports = new Set<number>();
  for (const entry of listProcessEntries()) {
    if (!isGeckoProcess(entry)) continue;
    const port = extractRemoteDebuggingPort(entry.commandLine);
    if (port !== null) ports.add(port);
  }
  return [...ports];
}

export function isLoopbackPortReachable(port: number, timeoutMs = 250): Promise<boolean> {
  return new Promise(resolve => {
    const socket = net.connect({ host: "127.0.0.1", port });
    const finish = (ok: boolean) => { socket.destroy(); resolve(ok); };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

export function isWebDriverBidiPort(port: number, timeoutMs = DEFAULT_BIDI_PROBE_TIMEOUT_MS): Promise<boolean> {
  return new Promise(resolve => {
    const socket = net.connect({ host: "127.0.0.1", port });
    let settled = false;
    let head = "";
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once("error", () => finish(false));
    socket.once("close", () => finish(false));
    socket.once("connect", () => {
      socket.write(
        `GET /session HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`,
      );
    });
    socket.on("data", chunk => {
      head += chunk.toString("latin1");
      if (/^HTTP\/1\.[01]\s+101\b/i.test(head)) {
        finish(true);
        return;
      }
      if (head.includes("\r\n\r\n") || head.length >= 256) {
        finish(false);
      }
    });
  });
}

export async function filterBidiPorts(ports: number[], timeoutMs = DEFAULT_BIDI_PROBE_TIMEOUT_MS): Promise<number[]> {
  const unique = [...new Set(ports)].filter(port => Number.isInteger(port) && port >= 1024 && port <= 65535);
  const checks = await Promise.all(unique.map(async port => ({ port, ok: await isWebDriverBidiPort(port, timeoutMs) })));
  return checks.filter(item => item.ok).map(item => item.port);
}

export function discoverFirefoxFastPorts(options: { includeDefaults?: boolean } = {}): number[] {
  const ports: number[] = [];
  const push = (port: number | null | undefined) => {
    if (typeof port === "number" && Number.isInteger(port) && port >= 1024 && port <= 65535 && !ports.includes(port)) ports.push(port);
  };
  push(parseValidPort(process.env.CODEX_FIREFOX_REMOTE_PORT));
  for (const port of readFirefoxDevToolsPorts()) push(port);
  if (options.includeDefaults !== false) {
    for (const port of FALLBACK_FIREFOX_PORTS) push(port);
  }
  return ports;
}

export function discoverFirefoxCandidatePorts(options: { includeDefaults?: boolean } = {}): number[] {
  const ports: number[] = [];
  const push = (port: number | null | undefined) => {
    if (typeof port === "number" && Number.isInteger(port) && port >= 1024 && port <= 65535 && !ports.includes(port)) ports.push(port);
  };
  push(parseValidPort(process.env.CODEX_FIREFOX_REMOTE_PORT));
  push(inspectParentFirefoxProcess()?.port);
  for (const port of discoverRunningFirefoxPorts()) push(port);
  for (const port of readFirefoxDevToolsPorts()) push(port);
  if (options.includeDefaults !== false) {
    for (const port of FALLBACK_FIREFOX_PORTS) push(port);
  }
  return ports;
}
