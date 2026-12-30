import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { decisionChoice,decisionServices } from "../../../src/shared/decision-catalog.ts";
import { PRODUCT } from "../../../src/shared/product.ts";
import { protectKey,revealKey } from "./credentials.js";

function writePrivateAtomic(file: string, content: string): void {
  const directory = path.dirname(file);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (process.platform !== "win32") fs.chmodSync(directory, 0o700);
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, content, { flag: "wx", mode: 0o600 });
    const deadline = Date.now() + 1000;
    for (;;) {
      try { fs.renameSync(temp, file); break; }
      catch (error) {
        if (!["EPERM", "EBUSY", "EACCES"].includes((error as NodeJS.ErrnoException).code ?? "") || Date.now() >= deadline) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
      }
    }
    if (process.platform !== "win32") fs.chmodSync(file, 0o600);
  } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}

export const providerSettingsSchema = z.object({
  provider: z.enum(["off", "jev", "openai-decisions"]).default("off"),
  route: z.enum(["typesafe", "openrouter", "openai"]).default("typesafe"),
  shareText: z.boolean().default(false), shareImages: z.boolean().default(false),
  textModel: z.string().regex(/^[\w/.+-]{1,100}$/).optional(),
  imageModelOverride: z.string().regex(/^[\w/.+-]{1,100}$/).optional(),
  keyEnv: z.string().regex(/^[A-Z_][A-Z0-9_]*$/).default(decisionServices.typesafe.keyEnv),
});
export type ProviderSettings = z.infer<typeof providerSettingsSchema>;
export const LUNA_MODEL = decisionChoice({ provider: "openai-decisions", route: "openrouter" })!.model;
export function providerModel(settings: ProviderSettings, image = false): string | null {
  if (settings.provider === "off") return null;
  const choice = decisionChoice(settings);
  return (image ? settings.imageModelOverride ?? choice?.imageModel : settings.textModel ?? choice?.model) ?? null;
}
export function providerSettingsPath(): string {
  const base = process.env.AGENT_BROWSER_PROVIDER_DIR ?? (process.platform === "win32" ?
    path.join(process.env.LOCALAPPDATA ?? os.homedir(), PRODUCT.runtimeDirectory[0], "providers") :
    path.join(process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config"), PRODUCT.runtimeDirectory[0].toLowerCase(), "providers"));
  return path.join(base, "settings.json");
}
export function credentialPath(): string { return path.join(path.dirname(providerSettingsPath()), "credentials.json"); }
export function providerKey(settings: ProviderSettings): string | undefined {
  try {
    const stored = z.record(z.string(), z.string()).parse(JSON.parse(fs.readFileSync(credentialPath(), "utf8")));
    const protectedKey = stored[settings.route];
    if (protectedKey) return revealKey(protectedKey);
  } catch { /* Environment-only installations need no credential file. */ }
  return process.env[settings.keyEnv];
}
export function storeProviderKey(route: ProviderSettings["route"], key: string | null): void {
  const file = credentialPath();
  let credentials: Record<string, string> = {};
  try { credentials = z.record(z.string(), z.string()).parse(JSON.parse(fs.readFileSync(file, "utf8"))); } catch { /* First setup. */ }
  if (key === null) delete credentials[route]; else credentials[route] = protectKey(key);
  writePrivateAtomic(file, JSON.stringify(credentials));
}
export function getProviderSettings(): ProviderSettings {
  const file = providerSettingsPath();
  if (!fs.existsSync(file)) return providerSettingsSchema.parse({});
  try {
    return providerSettingsSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")) as unknown);
  } catch {
    return providerSettingsSchema.parse({});
  }
}
export function configureProvider(settings: unknown): ProviderSettings {
  const validated = providerSettingsSchema.parse(settings);
  if (validated.provider !== "off" && !decisionChoice(validated)) throw new Error("Invalid provider and route");
  writePrivateAtomic(providerSettingsPath(), JSON.stringify(validated, null, 2) + "\n");
  return validated;
}
export function providerStatus() {
  const settings = getProviderSettings();
  let stored: Record<string, string> = {};
  try { stored = z.record(z.string(), z.string()).parse(JSON.parse(fs.readFileSync(credentialPath(), "utf8"))); } catch { /* Environment-only setup. */ }
  // Presence only: decrypting here would spawn PowerShell on every status poll.
  const credentialConfigured = Boolean(stored[settings.route] || process.env[settings.keyEnv]);
  const credentialRoutes = Object.keys(decisionServices).filter(route => Boolean(stored[route] || process.env[route === settings.route ? settings.keyEnv : decisionServices[route as ProviderSettings["route"]].keyEnv]));
  const ready = settings.provider !== "off" && (settings.provider !== "openai-decisions" || settings.route !== "typesafe") && (settings.provider !== "jev" || settings.route !== "openai") && settings.shareText && credentialConfigured;
  return { ...settings, ready, credentialConfigured, credentialRoutes, model: providerModel(settings), imageModel: providerModel(settings, true),
    reason: ready ? null : "Disabled, text sharing not enabled, or credential environment variable missing" };
}
