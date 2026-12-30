import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect,test } from "bun:test";
import { routeFailureReply } from "../../src/control/browser-broker.ts";
import { FrameDecoder,writeFrame } from "../../src/shared/node-framing.ts";

test("a failed request gets a retryable error instead of shutting the broker down", () => {
  const restarting = Object.assign(new Error("Browser worker is restarting"), { code: "worker_restarting" });
  expect(routeFailureReply({ jsonrpc: "2.0", id: 7, method: "ping" }, restarting)).toEqual({ jsonrpc: "2.0", id: 7,
    error: { code: -32000, message: "Browser worker is restarting", data: { code: "worker_restarting", retryable: true, uncertain: false } } });
  const other = routeFailureReply({ id: "a", method: "tabs.list" }, new Error("boom")) as { error: { data: { code: string } } };
  expect(other.error.data.code).toBe("route_failed");
});

test("notifications and responses never get an error reply", () => {
  const error = new Error("x");
  expect(routeFailureReply({ method: "event" }, error)).toBeNull();
  expect(routeFailureReply({ id: 1, result: {} }, error)).toBeNull();
  expect(routeFailureReply(null, error)).toBeNull();
});

test("broker replays profile.hello silently when respawning a crashed browser worker", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "broker-replay-"));
  const root = path.join(dir, "release");
  const workerFile = path.join(root, "native-host", "dist", "runtime.js");
  fs.mkdirSync(path.dirname(workerFile), { recursive: true });
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "codex-for-firefox", version: "1.0.0", browserContractVersion: 1, supportedBrowserContractVersions: [1] }));
  fs.writeFileSync(path.join(dir, "runtime.json"), JSON.stringify({ schemaVersion: 2, root, version: "1.0.0", channel: "production", autoUpdate: false, desired: { root, version: "1.0.0", contractVersion: 1 } }));
  const framingUrl = pathToFileURL(path.resolve("src/shared/node-framing.ts")).href;
  fs.writeFileSync(workerFile, `
import { FrameDecoder, writeFrame } from ${JSON.stringify(framingUrl)};
let helloProfileId = null;
const dec = new FrameDecoder({ onMessage: (msg) => {
  if (msg.method === "profile.hello") {
    helloProfileId = msg.params?.profileId ?? null;
    void writeFrame(process.stdout, { jsonrpc: "2.0", id: msg.id, result: { ok: true, pid: process.pid, profileId: helloProfileId } });
    return;
  }
  if (msg.method === "crash") { process.exit(2); }
  if (msg.method === "whoami") {
    void writeFrame(process.stdout, { jsonrpc: "2.0", id: msg.id, result: { pid: process.pid, helloProfileId } });
  }
} });
process.stdin.on("data", chunk => dec.push(chunk));
`);
  const brokerUrl = pathToFileURL(path.resolve("src/control/browser-broker.ts")).href;
  const child = spawn(process.execPath, ["-e", `import { runBrowserBroker } from ${JSON.stringify(brokerUrl)}; await runBrowserBroker(process.argv[1]);`, dir], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const received: Array<Record<string, unknown>> = [];
  const waiters: Array<() => void> = [];
  const decoder = new FrameDecoder({ onMessage: msg => { received.push(msg as Record<string, unknown>); while (waiters.length) waiters.shift()!(); } });
  child.stdout.on("data", chunk => decoder.push(chunk));
  const waitForId = async (id: number) => {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const found = received.find(m => m.id === id);
      if (found) return found;
      await new Promise<void>(resolve => { const t = setTimeout(resolve, 100); waiters.push(() => { clearTimeout(t); resolve(); }); });
    }
    throw new Error(`Timed out waiting for id=${id}; received=${JSON.stringify(received)}`);
  };
  try {
    await writeFrame(child.stdin, { jsonrpc: "2.0", id: 1, method: "profile.hello", params: { profileId: "profile-abc", extensionVersion: "1.0.0" } });
    const helloReply = await waitForId(1);
    const firstPid = (helloReply.result as Record<string, unknown>).pid;
    expect((helloReply.result as Record<string, unknown>).profileId).toBe("profile-abc");

    await writeFrame(child.stdin, { jsonrpc: "2.0", id: 2, method: "crash", params: {} });
    const crashReply = await waitForId(2);
    expect((crashReply.error as Record<string, unknown> & { data?: { code?: string } })?.data?.code).toBe("worker_restarted");

    await writeFrame(child.stdin, { jsonrpc: "2.0", id: 3, method: "whoami", params: {} });
    const whoamiReply = await waitForId(3);
    const whoami = whoamiReply.result as Record<string, unknown>;
    expect(whoami.pid).not.toBe(firstPid);
    expect(whoami.helloProfileId).toBe("profile-abc");
    // Internal replayed profile.hello response must be swallowed and never leaked to extension stdout.
    expect(received.filter(m => typeof m.id === "string" && m.id.startsWith("controller-hello-"))).toHaveLength(0);
  } finally {
    child.kill("SIGTERM");
    await new Promise<void>(resolve => child.once("exit", () => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}, 15000);
