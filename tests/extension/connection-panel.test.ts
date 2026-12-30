import { expect,test } from "bun:test";
import { connectionPanelMessage,isExtensionPanelSender } from "../../extension-src/entrypoints/background/connection-panel.ts";
import { NativeRpc } from "../../extension-src/entrypoints/background/native-rpc.ts";
import { popupMessageSchema } from "../../extension-src/entrypoints/background/popup-schema.ts";
import { requiresRuntimeSetup,runtimeSetupCommand } from "../../extension-src/runtime-update.ts";

test("legacy hosts expose one-time setup instead of an update action they cannot execute", async () => {
  const calls: string[] = [];
  const rpc = { request: async (method: string) => {
    calls.push(method);
    if (method === "control.capabilities") throw new Error("Method not found");
    if (method === "runtime.updateStatus") return { supported: true, installedVersion: "1.10.2" };
    throw new Error(`Unexpected mutation: ${method}`);
  } } as unknown as NativeRpc;
  const dependencies = { rpc, extensionId: "fixture", idle: () => true };
  const status = await connectionPanelMessage({ type: "GET_RUNTIME_UPDATES" }, { id: "fixture" }, dependencies);
  expect(requiresRuntimeSetup(status)).toBe(true);
  expect(status.reason).toContain(runtimeSetupCommand);
  const action = await connectionPanelMessage({ type: "INSTALL_RUNTIME_UPDATE" }, { id: "fixture" }, dependencies);
  expect(requiresRuntimeSetup(action)).toBe(true);
  expect(action.state).toBe("blocked");
  expect(calls).not.toContain("runtime.updateNow");
});

test("controller updates preserve approval and job polling, without replaying a rejected update", async () => {
  const calls: [string, unknown][] = [];
  const job = { id: "fixture-job", kind: "update", state: "queued", code: "queued", updatedAt: 1 };
  let rejectUpdate = false;
  const rpc = { request: async (method: string, params: unknown) => {
    calls.push([method, params]);
    if (method === "control.capabilities") return { protocolVersion: 2, methods: ["control.update", "control.job"] };
    if (method === "control.update" && rejectUpdate) throw new Error("Update rejected");
    return job;
  } } as unknown as NativeRpc;
  const dependencies = { rpc, extensionId: "fixture", idle: () => true };
  expect(await connectionPanelMessage({ type: "INSTALL_RUNTIME_UPDATE", params: { approvedMajor: true } }, { id: "fixture" }, dependencies)).toEqual(job);
  expect(await connectionPanelMessage({ type: "GET_LOCAL_ACTION", params: { id: job.id } }, { id: "fixture" }, dependencies)).toEqual(job);
  expect(calls).toContainEqual(["control.update", { approvedMajor: true }]);
  expect(calls).toContainEqual(["control.job", { id: job.id }]);
  rejectUpdate = true;
  await expect(connectionPanelMessage({ type: "INSTALL_RUNTIME_UPDATE" }, { id: "fixture" }, dependencies)).rejects.toThrow("Update rejected");
  expect(calls.filter(([method]) => method === "control.update")).toHaveLength(2);
  expect(calls.some(([method]) => method === "runtime.updateNow")).toBe(false);
});

test("a current controller is recognized even when its worker omits legacy harness inventory", async () => {
  const snapshot = { host: { version: "2.0.1", pid: 42 }, clients: [] };
  const rpc = { request: async (method: string) => method === "control.capabilities" ? { protocolVersion: 2 } : snapshot } as unknown as NativeRpc;
  const result = await connectionPanelMessage({ type: "GET_HARNESS_CONNECTIONS" }, { id: "fixture" }, { rpc, extensionId: "fixture", idle: () => true });
  expect(result).toEqual({ ...snapshot, controllerSupported: true });
});

test("a native port is only connecting until its first successful host response, and reconnect ignores old-port callbacks", async () => {
  const ports: any[] = [], states: string[] = [];
  const chrome = { runtime: { connectNative() { const port = { message: (_: unknown) => {}, disconnected: () => {}, onMessage: { addListener(fn: any) { port.message = fn; } }, onDisconnect: { addListener(fn: any) { port.disconnected = fn; } }, postMessage(message: any) { queueMicrotask(() => port.message({ id: message.id, result: "pong" })); }, disconnect() { port.disconnected(); } }; ports.push(port); return port; } } };
  const rpc = new NativeRpc({ chrome: chrome as any, hostName: "fixture", timeoutMs: 100, status: patch => { if (patch.state) states.push(patch.state); }, connected() {}, disconnected() {} });
  rpc.connect(); expect(states.at(-1)).toBe("connecting");
  await rpc.request("ping", {}); expect(states.at(-1)).toBe("connected");
  rpc.reconnect(); expect(ports).toHaveLength(2); expect(states.at(-1)).toBe("connecting");
  ports[0].disconnected(); expect(states.at(-1)).toBe("connecting");
  await rpc.request("ping", {}); expect(states.at(-1)).toBe("connected");
  ports[1].postMessage = () => {};
  rpc.heartbeat();
  ports[1].disconnected();
  rpc.reconnect(); expect(ports).toHaveLength(3);
  await Promise.resolve(); await Promise.resolve();
  expect(states.at(-1)).toBe("connecting");
  await rpc.request("ping", {}); expect(states.at(-1)).toBe("connected");
});

test("connection controls reject website callers and refuse reconnects during browser work", async () => {
  let reconnected = false;
  const rpc = { idle: () => true, reconnect() { reconnected = true; }, request: async () => ({ clients: [] }) } as unknown as NativeRpc;
  const dependencies = { rpc, extensionId: "fixture", idle: () => false };
  await expect(connectionPanelMessage({ type: "GET_HARNESS_CONNECTIONS" }, { id: "fixture", tab: {} }, dependencies)).rejects.toThrow("extension panel");
  await expect(connectionPanelMessage({ type: "RECONNECT_NATIVE_HOST" }, { id: "fixture" }, dependencies)).rejects.toThrow("Finish browser work");
  expect(reconnected).toBe(false);
  const panelUrl = "chrome-extension://fixture/popup.html";
  await expect(connectionPanelMessage({ type: "GET_HARNESS_CONNECTIONS" }, { id: "fixture", tab: { url: "https://fixture.test" }, url: panelUrl, frameId: 2 }, { ...dependencies, panelUrl })).rejects.toThrow("extension panel");
  expect(await connectionPanelMessage({ type: "GET_HARNESS_CONNECTIONS" }, { id: "fixture", tab: { url: panelUrl }, url: panelUrl, frameId: 0 }, { ...dependencies, panelUrl })).toEqual({ clients: [] });
  await connectionPanelMessage({ type: "RECONNECT_NATIVE_HOST" }, { id: "fixture" }, { ...dependencies, idle: () => true });
  expect(reconnected).toBe(true);
});

test("read-only panel polling does not block Firefox relaunch while mutating RPCs still gate it", async () => {
  const posted: Array<{ id: number; method: string }> = [];
  let deliver: (message: unknown) => void = () => {};
  const port = {
    onMessage: { addListener(fn: typeof deliver) { deliver = fn; } },
    onDisconnect: { addListener() {} },
    postMessage(message: { id: number; method: string }) { posted.push(message); },
    disconnect() {},
  };
  const rpc = new NativeRpc({
    chrome: { runtime: { connectNative: () => port } } as any,
    hostName: "fixture",
    timeoutMs: 1000,
    status() {},
    connected() {},
    disconnected() {},
  });
  rpc.connect();
  const dependencies = { rpc, extensionId: "fixture", idle: () => true };

  // Start read-only popup status poll + heartbeat and leave them in-flight.
  const statusPromise = connectionPanelMessage({ type: "GET_FIREFOX_STATUS" }, { id: "fixture" }, dependencies);
  const connectionsPromise = connectionPanelMessage({ type: "GET_HARNESS_CONNECTIONS" }, { id: "fixture" }, dependencies);
  rpc.heartbeat();
  expect(rpc.idle()).toBe(true);

  // Clicking Restart Firefox must proceed immediately even while read-only polls are pending.
  const relaunchPromise = connectionPanelMessage({ type: "RELAUNCH_FIREFOX_DEBUG" }, { id: "fixture" }, dependencies);
  const relaunchMsg = posted.find(item => item.method === "firefox.relaunch");
  expect(relaunchMsg).toBeDefined();
  // Mutating request in-flight makes rpc.idle() false and blocks another relaunch/reconnect.
  expect(rpc.idle()).toBe(false);
  await expect(connectionPanelMessage({ type: "RECONNECT_NATIVE_HOST" }, { id: "fixture" }, dependencies)).rejects.toThrow("Finish browser work");

  for (const item of posted) {
    deliver({ id: item.id, result: item.method === "firefox.relaunch" ? { relaunching: true } : item.method === "connections.list" ? { clients: [] } : { ready: false, launchRequired: true } });
  }
  expect(await relaunchPromise).toEqual({ relaunching: true });
  expect(await statusPromise).toEqual({ ready: false, launchRequired: true });
  await connectionsPromise;
  expect(rpc.idle()).toBe(true);
});

test("popupMessageSchema accepts explicit route for REMOVE_DECISION_KEY and rejects invalid routes", () => {
  expect(popupMessageSchema.safeParse({ type: "REMOVE_DECISION_KEY", route: "openai" }).success).toBe(true);
  expect(popupMessageSchema.safeParse({ type: "REMOVE_DECISION_KEY", route: "openrouter" }).success).toBe(true);
  expect(popupMessageSchema.safeParse({ type: "REMOVE_DECISION_KEY", route: "typesafe" }).success).toBe(true);
  expect(popupMessageSchema.safeParse({ type: "REMOVE_DECISION_KEY" }).success).toBe(true);
  expect(popupMessageSchema.safeParse({ type: "REMOVE_DECISION_KEY", route: "invalid-route" }).success).toBe(false);
});

test("isExtensionPanelSender allows popup and own top-level popup tab while rejecting content scripts and foreign senders", () => {
  const panelUrl = "moz-extension://ext-id/popup.html";
  expect(isExtensionPanelSender({ id: "ext-id" }, "ext-id", panelUrl)).toBe(true);
  expect(isExtensionPanelSender({ id: "ext-id", url: `${panelUrl}?view=settings`, tab: { url: panelUrl }, frameId: 0 }, "ext-id", panelUrl)).toBe(true);
  expect(isExtensionPanelSender({ id: "ext-id", url: "https://example.com/", tab: { url: "https://example.com/" }, frameId: 0 }, "ext-id", panelUrl)).toBe(false);
  expect(isExtensionPanelSender({ id: "ext-id", url: panelUrl, tab: { url: panelUrl }, frameId: 1 }, "ext-id", panelUrl)).toBe(false);
  expect(isExtensionPanelSender({ id: "other-ext" }, "ext-id", panelUrl)).toBe(false);
});
