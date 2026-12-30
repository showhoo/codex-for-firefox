import { test, expect } from "bun:test";
import { FirefoxBackend, remoteValue, validateEndpoint } from "../../native-host/src/firefox/backend.ts";

test("remote transport rejects non-loopback, authenticated, or ambiguous endpoints", () => {
  expect(validateEndpoint("ws://127.0.0.1:9223/session")).toBe("ws://127.0.0.1:9223/session");
  for (const endpoint of ["ws://localhost:9223/session", "ws://0.0.0.0:9223/session", "ws://127.0.0.1:9223/session?token=secret", "wss://127.0.0.1:9223/session", "ws://name:secret@127.0.0.1:9223/session"]) expect(() => validateEndpoint(endpoint)).toThrow();
});
test("duplicate URLs cannot substitute for a verified extension nonce", async () => {
  const backend = new FirefoxBackend(); backend.connect = async () => {};
  let markers = { first: "a".repeat(32), second: "b".repeat(32) };
  backend.send = async (method, p) => method === "browsingContext.getTree" ? { contexts: [{ context: "first", url: "https://same.test/" }, { context: "second", url: "https://same.test/" }] } : { type: "success", result: { type: "string", value: markers[p.target?.context] } };
  await backend.attach(7, "b".repeat(32)); expect(backend.contexts.get(7)).toBe("second");
  await expect(backend.attach(8, "c".repeat(32))).rejects.toThrow("could not be verified");
  markers.first = markers.second;
  await expect(backend.attach(9, "b".repeat(32))).rejects.toThrow("could not be verified");
  expect([...backend.contexts.keys()]).toEqual([7]);
});
test("commands cannot use unclaimed tabs or objects from another tab", async () => {
  const backend = new FirefoxBackend(); backend.contexts.set(1, "owned"); backend.objects.set("node", { context: "other", sharedId: "node" });
  await expect(backend.command(2, "Runtime.evaluate", { expression: "1" })).rejects.toThrow("bridge required");
  await expect(backend.command(1, "DOM.setFileInputFiles", { objectId: "node", files: [] })).rejects.toThrow("Stale");
  await expect(backend.command(1, "Tracing.start")).rejects.toThrow("unsupported_capability");
});
test("trusted input uses BiDi actions and preserves pointer identity for dragging", async () => {
  const backend = new FirefoxBackend(); backend.contexts.set(3, "owned"); const calls = [];
  backend.send = async (method, p) => { calls.push({ method, p }); return {}; };
  await backend.command(3, "Input.dispatchMouseEvent", { type: "mouseMoved", x: 10, y: 20 });
  await backend.command(3, "Input.dispatchMouseEvent", { type: "mousePressed", button: "left" });
  await backend.command(3, "Input.dispatchMouseEvent", { type: "mouseMoved", x: 80, y: 90 });
  await backend.command(3, "Input.dispatchMouseEvent", { type: "mouseReleased", button: "left" });
  expect(calls.every(c => c.method === "input.performActions" && c.p.context === "owned" && c.p.actions[0].id === "opencode-pointer")).toBe(true);
  expect(calls.map(c => c.p.actions[0].actions[0].type)).toEqual(["pointerMove", "pointerDown", "pointerMove", "pointerUp"]);
});
test("remote values deserialize nested arrays and records", () => {
  expect(remoteValue({ type: "object", value: [["items", { type: "array", value: [{ type: "number", value: 2 }, { type: "null" }] }]] })).toEqual({ items: [2, null] });
});

test("finalizing one tab preserves another session and releases the last BiDi session", async () => {
  const backend = new FirefoxBackend(); const calls = [];
  backend.contexts.set(1, "first"); backend.contexts.set(2, "second");
  backend.sessionId = "owned-session"; backend.socket = { readyState: 1, close() { calls.push("socket.close"); } };
  backend.send = async method => { calls.push(method); return {}; };
  await backend.detach(1);
  expect(backend.contexts.get(2)).toBe("second");
  expect(calls.includes("session.end")).toBe(false);
  await backend.detach(2);
  expect(calls.filter(method => method === "session.end").length).toBe(1);
  expect(backend.sessionId).toBe(null);
});

test("reset removes only this tab's environment preloads", async () => {
  const backend = new FirefoxBackend(); const calls = [];
  backend.contexts.set(1, "first"); backend.contexts.set(2, "second");
  backend.environmentPreloads.set(1, ["one"]); backend.environmentPreloads.set(2, ["two"]);
  backend.send = async (method, params) => { calls.push({ method, params }); return {}; };
  await backend.command(1, "Emulation.clearDeviceMetricsOverride");
  expect(calls[0]).toEqual({ method: "script.removePreloadScript", params: { script: "one" } });
  expect(backend.environmentPreloads.get(2)).toEqual(["two"]);
  expect(calls.at(-1).params.context).toBe("first");
});

test("native prompt recovery uses its owned child context without querying the blocked page", async () => {
  const backend = new FirefoxBackend(), calls = [];
  backend.contexts.set(1, "owned-root"); backend.frameTabs.set("owned-child", 1);
  backend.event({ method: "browsingContext.userPromptOpened", params: { context: "owned-child", type: "prompt", message: "Fixture" } });
  backend.send = async (method, params) => { calls.push({ method, params }); return {}; };
  await backend.command(1, "Page.handleJavaScriptDialog", { agentFrameId: "old-frame", accept: false });
  expect(calls).toEqual([{ method: "browsingContext.handleUserPrompt", params: { context: "owned-child", accept: false } }]);
});

test("failed attachment removes its own preload without affecting another tab", async () => {
  const backend = new FirefoxBackend(), removed = [];
  backend.connect = async () => {};
  backend.contexts.set(2, "another-tab"); backend.preloads.set(2, "another-preload");
  backend.send = async (method, params) => {
    if (method === "browsingContext.getTree") return { contexts: [{ context: "fixture" }] };
    if (method === "script.evaluate") return { type: "success", result: { type: "string", value: "a".repeat(32) } };
    if (method === "script.addPreloadScript") return { script: "failed-preload" };
    if (method === "script.callFunction") throw Error("Attachment interrupted");
    if (method === "script.removePreloadScript") removed.push(params.script);
    return {};
  };
  await expect(backend.attach(1, "a".repeat(32))).rejects.toThrow("Attachment interrupted");
  expect(backend.contexts.has(1)).toBe(false); expect(backend.preloads.has(1)).toBe(false);
  expect(removed).toEqual(["failed-preload"]);
  expect(backend.contexts.get(2)).toBe("another-tab"); expect(backend.preloads.get(2)).toBe("another-preload");
});

function makeFakeBidiWebSocket({ urls, hasOrphanRef, orphanSessionId = "orphan-session-1234", nextSessionId = "fresh-session-5678" }) {
  return class FakeWebSocket {
    static OPEN = 1;
    readyState = 1;
    listeners = new Map();
    constructor(url) {
      this.url = url;
      urls.push(url);
      queueMicrotask(() => this.emit("open", {}));
    }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) ?? [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    emit(type, event) {
      for (const fn of this.listeners.get(type) ?? []) fn(event);
    }
    send(raw) {
      const msg = JSON.parse(raw);
      queueMicrotask(() => {
        if (this.url.endsWith(`/${orphanSessionId}`) && msg.method === "session.end") {
          hasOrphanRef.value = false;
          this.emit("message", { data: JSON.stringify({ id: msg.id, type: "success", result: {} }) });
          return;
        }
        if (msg.method === "session.new") {
          if (hasOrphanRef.value) {
            this.emit("message", { data: JSON.stringify({ id: msg.id, type: "error", error: "session not created", message: "Maximum number of active sessions" }) });
          } else {
            this.emit("message", { data: JSON.stringify({ id: msg.id, type: "success", result: { sessionId: nextSessionId, capabilities: { browserVersion: "145.0" } } }) });
          }
          return;
        }
        if (msg.method === "session.end") {
          this.emit("message", { data: JSON.stringify({ id: msg.id, type: "success", result: {} }) });
          return;
        }
        this.emit("message", { data: JSON.stringify({ id: msg.id, type: "success", result: {} }) });
      });
    }
    close() {
      this.readyState = 3;
      this.emit("close", {});
    }
  };
}

test("connect recovers an orphaned BiDi session via persisted session ID", async () => {
  const urls = [];
  const hasOrphanRef = { value: true };
  let persisted = "orphan-session-1234";
  const FakeWs = makeFakeBidiWebSocket({ urls, hasOrphanRef });
  const backend = new FirefoxBackend({
    endpoint: "ws://127.0.0.1:9223/session",
    WebSocketImpl: FakeWs,
    readSessionId: () => persisted,
    writeSessionId: (_endpoint, id) => { persisted = id; },
  });
  await backend.connect();
  expect(urls).toEqual(["ws://127.0.0.1:9223/session", "ws://127.0.0.1:9223/session/orphan-session-1234"]);
  expect(backend.sessionId).toBe("fresh-session-5678");
  expect(persisted).toBe("fresh-session-5678");
  await backend.close();
  expect(persisted).toBe(null);
});

test("connect surfaces clear guidance when an external BiDi session blocks new sessions", async () => {
  const urls = [];
  const hasOrphanRef = { value: true };
  const FakeWs = makeFakeBidiWebSocket({ urls, hasOrphanRef });
  const backend = new FirefoxBackend({
    endpoint: "ws://127.0.0.1:9223/session",
    WebSocketImpl: FakeWs,
    readSessionId: () => null,
    writeSessionId: () => {},
  });
  await expect(backend.connect()).rejects.toThrow("active WebDriver BiDi session");
});

test("close preserves persisted session ID when session.end fails or socket is broken so next connect recovers it", async () => {
  const urls = [];
  const hasOrphanRef = { value: false };
  let persisted = null;
  const FakeWs = makeFakeBidiWebSocket({ urls, hasOrphanRef, orphanSessionId: "fresh-session-5678", nextSessionId: "fresh-session-5678" });
  const backend = new FirefoxBackend({
    endpoint: "ws://127.0.0.1:9223/session",
    WebSocketImpl: FakeWs,
    readSessionId: () => persisted,
    writeSessionId: (_endpoint, id) => { persisted = id; },
  });
  await backend.connect();
  expect(persisted).toBe("fresh-session-5678");
  // Simulate a dead socket before close(): session.end cannot run, so persisted ID must stay for orphan recovery.
  backend.socket.readyState = 3;
  await backend.close();
  expect(persisted).toBe("fresh-session-5678");

  // Next FirefoxBackend instance recovers the orphaned session instead of failing with Maximum number of active sessions.
  hasOrphanRef.value = true;
  const secondUrls = [];
  const RecoveryWs = makeFakeBidiWebSocket({ urls: secondUrls, hasOrphanRef, orphanSessionId: "fresh-session-5678", nextSessionId: "recovered-session-9999" });
  const second = new FirefoxBackend({
    endpoint: "ws://127.0.0.1:9223/session",
    WebSocketImpl: RecoveryWs,
    readSessionId: () => persisted,
    writeSessionId: (_endpoint, id) => { persisted = id; },
  });
  await second.connect();
  expect(secondUrls).toEqual(["ws://127.0.0.1:9223/session", "ws://127.0.0.1:9223/session/fresh-session-5678"]);
  expect(second.sessionId).toBe("recovered-session-9999");
  expect(persisted).toBe("recovered-session-9999");

  // Also preserve persisted ID when session.end fails on an open socket.
  second.send = async () => { throw new Error("session.end timed out"); };
  await second.close();
  expect(persisted).toBe("recovered-session-9999");
});

test("browsingContext.contextDestroyed clears preloads, objects, dialogs and closes the BiDi session when the last tab closes", async () => {
  const backend = new FirefoxBackend();
  const calls = [];
  backend.contexts.set(1, "root-ctx");
  backend.frameTabs.set("child-ctx", 1);
  backend.preloads.set(1, "preload-1");
  backend.environmentPreloads.set(1, ["env-1"]);
  backend.dialogs.set(1, "child-ctx");
  backend.objects.set("child-obj", { context: "child-ctx", sharedId: "child-obj" });
  backend.objects.set("root-obj", { context: "root-ctx", sharedId: "root-obj" });
  backend.sessionId = "active-session";
  backend.socket = { readyState: 1, close() { calls.push("socket.close"); } };
  backend.send = async (method, params) => { calls.push({ method, params }); return {}; };

  // Child frame destruction must keep the root tab and BiDi session alive.
  backend.event({ method: "browsingContext.contextDestroyed", params: { context: "child-ctx" } });
  expect(backend.contexts.get(1)).toBe("root-ctx");
  expect(backend.frameTabs.has("child-ctx")).toBe(false);
  expect(backend.objects.has("child-obj")).toBe(false);
  expect(backend.objects.has("root-obj")).toBe(true);
  expect(backend.dialogs.has(1)).toBe(false);
  expect(backend.sessionId).toBe("active-session");

  // Root tab destruction must clean all per-tab state, remove preloads, and close the session.
  backend.event({ method: "browsingContext.contextDestroyed", params: { context: "root-ctx" } });
  await new Promise(resolve => setTimeout(resolve, 10));
  expect(backend.contexts.size).toBe(0);
  expect(backend.preloads.size).toBe(0);
  expect(backend.environmentPreloads.size).toBe(0);
  expect(backend.objects.size).toBe(0);
  expect(backend.sessionId).toBe(null);
  expect(calls.some(c => c?.method === "script.removePreloadScript" && c.params.script === "preload-1")).toBe(true);
  expect(calls.some(c => c?.method === "script.removePreloadScript" && c.params.script === "env-1")).toBe(true);
  expect(calls.some(c => c?.method === "session.end")).toBe(true);
});

test("detach still releases local tab state and closes the BiDi session when cleanup times out", async () => {
  const backend = new FirefoxBackend();
  const calls = [];
  backend.contexts.set(1, "hung-root");
  backend.preloads.set(1, "preload-hung");
  backend.dialogs.set(1, "hung-root");
  backend.objects.set("obj-1", { context: "hung-root", sharedId: "obj-1" });
  backend.sessionId = "hung-session";
  backend.socket = { readyState: 1, close() { calls.push("socket.close"); } };
  backend.send = async (method) => {
    calls.push(method);
    if (method === "input.releaseActions") throw Object.assign(new Error("timed out"), { code: "TIMEOUT" });
    return {};
  };
  await expect(backend.detach(1)).rejects.toThrow("timed out");
  expect(backend.contexts.size).toBe(0);
  expect(backend.preloads.size).toBe(0);
  expect(backend.dialogs.size).toBe(0);
  expect(backend.objects.size).toBe(0);
  expect(backend.sessionId).toBe(null);
  expect(calls).toContain("session.end");
});

test("Page.handleJavaScriptDialog forwards empty string promptText as userText", async () => {
  const backend = new FirefoxBackend(), calls = [];
  backend.contexts.set(1, "owned-root");
  backend.send = async (method, params) => { calls.push({ method, params }); return {}; };
  await backend.command(1, "Page.handleJavaScriptDialog", { accept: true, promptText: "" });
  expect(calls).toEqual([{ method: "browsingContext.handleUserPrompt", params: { context: "owned-root", accept: true, userText: "" } }]);
});
