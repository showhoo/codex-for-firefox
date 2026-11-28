/** Product metadata shared by setup, runtime reporting and the extension. */
export const harnessDefinitions = {
  codex: { label: "Codex", command: "codex", packages: ["@openai/codex"], icon: "/images/harness/codex-light.png", clientPattern: "codex", desktop: "Codex", configOnly: false },
  opencode: { label: "OpenCode", command: "opencode", packages: ["@opencode/cli", "opencode-ai"], icon: "/images/harness/opencode.svg", clientPattern: "opencode", desktop: null, configOnly: false },
  dsh: { label: "DeepSeek Harness", command: "dsh", packages: ["@deepseek-ai/dsh"], icon: "/images/harness/deepseek.svg", clientPattern: "deepseek|\\bdsh\\b", desktop: null, configOnly: false },
  "claude-code": { label: "Claude Code", command: "claude", packages: ["@anthropic-ai/claude-code"], icon: "/images/harness/claude-code.svg", clientPattern: "claude[\\s_-]*code", desktop: null, configOnly: false },
  "claude-desktop": { label: "Claude Desktop", command: "", packages: [], icon: "/images/harness/claude-desktop.svg", clientPattern: "claude[\\s_-]*desktop", desktop: "Claude", configOnly: false },
  qoder: { label: "Qoder", command: "qoder", packages: [], icon: "/images/harness/qoder.svg", clientPattern: "qoder", desktop: null, configOnly: false },
  workbuddy: { label: "WorkBuddy", command: "", packages: [], icon: "/images/harness/workbuddy.svg", clientPattern: "workbuddy", desktop: null, configOnly: true },
  zcode: { label: "ZCode", command: "", packages: [], icon: "/images/harness/zcode.svg", clientPattern: "zcode", desktop: null, configOnly: true },
} as const;
export type HarnessTarget = keyof typeof harnessDefinitions;
export type HarnessId = HarnessTarget | "opencode-mcp";
export const harnessTargets = Object.keys(harnessDefinitions) as HarnessTarget[];
export const harnessClients = [...harnessTargets, "opencode-mcp"] as const;
export const harnessLabels = { ...Object.fromEntries(harnessTargets.map(id => [id, harnessDefinitions[id].label])) as Record<HarnessTarget, string>, claude: "Claude", mcp: "MCP client", sdk: "JavaScript / CLI" };
export const harnessEnv = (id: HarnessTarget, kind: "EXECUTABLE" | "CONFIG") => "CODEX_FIREFOX_" + id.replaceAll("-", "_").toUpperCase() + "_" + kind;
