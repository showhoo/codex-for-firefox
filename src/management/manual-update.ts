import fs from "node:fs";
import path from "node:path";
import { npmMetadata } from "../control/npm-client.ts";
import { parseRuntimeActivation } from "../control/state.ts";
import { createRuntimeUpdater,installGlobalRelease,newerRelease,releaseVersion } from "../control/update.ts";
import { desiredRuntime } from "../shared/runtime-config.ts";
import { record } from "../shared/values.ts";
import { nativeCodexMcpEnabled } from "./configuration.ts";
import { detectHarnesses } from "./harnesses.ts";
import { refreshBrowserMarketplace } from "./marketplace.ts";
import { planSkills } from "./skills.ts";
import { applyTransaction } from "./transaction.ts";

function refreshInstalledSkills(root: string) {
  const targets = detectHarnesses().filter(row => row.managed && (row.id !== "codex" || !nativeCodexMcpEnabled(fs.readFileSync(row.configPath, "utf8")))).map(row => row.id);
  return applyTransaction(planSkills(root, targets)).changedFiles.length;
}

export async function publishedVersion(metadata: () => Promise<unknown> = npmMetadata) {
  const data = record(await metadata());
  if (data.name !== "codex-for-firefox" || !releaseVersion(data.version)) throw new Error("invalid_release");
  return data.version;
}
export async function installPublishedUpdate(dir: string, {
  latest = publishedVersion, updater = createRuntimeUpdater({ dir }), globalInstall = installGlobalRelease, refreshSkills = refreshInstalledSkills, refreshMarketplace = refreshBrowserMarketplace, approvedMajor = false,
}: { latest?: typeof publishedVersion; updater?: ReturnType<typeof createRuntimeUpdater>; globalInstall?: typeof installGlobalRelease; refreshSkills?: typeof refreshInstalledSkills; refreshMarketplace?: typeof refreshBrowserMarketplace; approvedMajor?: boolean } = {}) {
  const before = updater.status({ includeParticipants: false });
  if (!before.supported || !releaseVersion(before.installedVersion)) return { ok: false, code: "unmanaged_runtime" };
  const version = await latest();
  if (!newerRelease(version, before.installedVersion) && before.stagedVersion !== version) return { ok: true, code: "already_current", version: before.installedVersion };
  await updater.tick(version, { manual: true, approvedMajor });
  const status = updater.status({ includeParticipants: false });
  if (status.state === "approval_required") return { ok: false, code: "major_approval_required", version };
  if (status.state === "retry" || status.state === "reconnect_required" || status.state === "failed") return { ok: false, code: status.state, version };
  await globalInstall(version);
  const activation = parseRuntimeActivation(JSON.parse(fs.readFileSync(path.join(dir, "runtime.json"), "utf8")) as unknown);
  const root = activation.stagedRelease?.version === version ? activation.stagedRelease.root : desiredRuntime(activation).root;
  if (typeof root === "string") refreshSkills(root);
  const marketplace = await refreshMarketplace({ version, dir });
  return { ok: true, code: status.stagedVersion ? "update_waiting" : "updated", version, marketplace };
}
