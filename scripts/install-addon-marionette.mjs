// Install an unpacked extension as a temporary add-on via Firefox's Marionette
// server. Marionette install never touches the WebDriver BiDi session slot,
// which Firefox 160 leaks permanently once used (max one active BiDi session
// per browser process, never freed on connection close). Usage:
//   node scripts/install-addon-marionette.mjs <port> <extensionDir> [<expectedIdRegex>]
import net from "node:net";

const port = Number(process.argv[2] ?? 0);
const dir = process.argv[3] ?? "";
const expect = process.argv[4] ? new RegExp(process.argv[4]) : null;
if (!port || !dir) { console.error("usage: install-addon-marionette.mjs <port> <extensionDir> [expectedIdRegex]"); process.exit(2); }

const fail = error => { console.error(JSON.stringify({ ok: false, error: String(error) })); process.exit(1); };
const portOpen = () => new Promise(resolve => { const s = net.connect(port, "127.0.0.1"); s.once("connect", () => { s.destroy(); resolve(true); }); s.once("error", () => resolve(false)); });
for (let i = 0; i < 120; i++) { if (await portOpen()) break; if (i === 119) fail("Marionette port never opened"); await new Promise(r => setTimeout(r, 500)); }
const socket = net.connect(port, "127.0.0.1");
socket.setTimeout(60000);
let buffer = "";
const readFrame = () => new Promise((resolve, reject) => {
  const pump = () => {
    const m = buffer.match(/^(\d+):/);
    if (!m) return;
    const len = Number(m[1]);
    if (buffer.length < m[0].length + len) return;
    const json = buffer.slice(m[0].length, m[0].length + len);
    buffer = buffer.slice(m[0].length + len);
    socket.off("data", onData);
    try { resolve(JSON.parse(json)); } catch (e) { reject(e); }
  };
  const onData = chunk => { buffer += String(chunk); pump(); };
  socket.on("data", onData);
  socket.once("error", e => { socket.off("data", onData); reject(e); });
  pump();
});

const command = async (id, name, params) => {
  const payload = JSON.stringify([0, id, name, params]);
  const replyPromise = readFrame();
  socket.write(payload.length + ":" + payload);
  const reply = await replyPromise;
  if (!Array.isArray(reply) || reply[0] !== 1) fail("bad Marionette reply: " + JSON.stringify(reply));
  if (reply[2] !== null) fail(name + " rejected: " + JSON.stringify(reply));
  return reply[3];
};

try {
  await new Promise((resolve, reject) => { socket.once("connect", resolve); socket.once("error", reject); });
  const greeting = await readFrame();
  if (greeting.applicationType !== "gecko") fail("unexpected Marionette greeting: " + JSON.stringify(greeting));
  // Addon:Install requires an active WebDriver session on this connection.
  await command(1, "WebDriver:NewSession", { capabilities: {} });
  const result = await command(2, "Addon:Install", { path: dir, temporary: true, allowPrivateBrowsing: false });
  try { await command(3, "WebDriver:DeleteSession", {}); } catch { /* best effort */ }
  const value = result && typeof result === "object" ? (result.value ?? "") : String(result ?? "");
  if (expect && !expect.test(String(value))) fail("unexpected extension id: " + value);
  console.log(JSON.stringify({ ok: true, extension: value }));
  socket.end();
  process.exit(0);
} catch (error) { fail(error); }
