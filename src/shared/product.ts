export const PRODUCT = Object.freeze({
  packageName: "codex-for-firefox",
  pluginId: "codex-browser-plugin",
  mcpBin: "codex-for-firefox-mcp",
  nativeHost: "com.codex.browser.plugin",
  firefoxExtensionId: "codex-for-firefox@showhoo.com",
  firefoxSelfHostedExtensionId: "codex-for-firefox-github@showhoo.com",
  runtimeDirectory: ["CodexFirefox", "browser"] as const,
  runtimeEnvironment: "CODEX_FIREFOX_RUNTIME_DIR",
});

export const CONTROL_PROTOCOL_VERSION = 2;
export const TOOL_CONTRACT_VERSION = 2;
export const LEGACY_BROWSER_CONTRACT_VERSION = 1;
export const BROWSER_CONTRACT_VERSION = 1;
