// Start the disposable E2E Firefox under Node. Bun's spawn on Windows can
// intermittently drop argv entirely (observed as an argument-less default
// Firefox instance), so process boundaries that must be exact go through Node.
// Usage: node scripts/start-test-firefox.mjs <executable> <profile> <bidiPort> [--visual]
// Prints {"pid":<number>} and stays attached to forward the browser's stdio into this pipe.
import { spawn } from "node:child_process";

const [executable, profile, bidiPort, ...rest] = process.argv.slice(2);
if (!executable || !profile || !bidiPort) { console.error("usage: start-test-firefox.mjs <executable> <profile> <bidiPort> [--visual]"); process.exit(2); }
const headless = rest.includes("--visual") ? [] : ["-headless"];
const child = spawn(executable, ["-marionette", "-no-remote", "-profile", profile, ...headless, "--remote-debugging-port", bidiPort], { stdio: ["ignore", "inherit", "inherit"], windowsHide: true });
console.log(JSON.stringify({ pid: child.pid }));
child.on("exit", code => process.exit(code ?? 0));
// Keep the process alive while the browser runs.
setInterval(() => {}, 1 << 30);
