import { browser } from "wxt/browser";

export const LANGUAGES = [
  { id: "en", label: "English" },
  { id: "fr", label: "Français" },
  { id: "es", label: "Español" },
  { id: "pt_BR", label: "Português (Brasil)" },
  { id: "ru", label: "Русский" },
  { id: "zh_CN", label: "中文（简体）" },
] as const;

const STORAGE_KEY = "languageOverride";
let overrideMessages: Record<string, string> | null = null;

function substitute(template: string, substitutions?: string | string[]): string {
  if (!substitutions) return template;
  const list = Array.isArray(substitutions) ? substitutions : [substitutions];
  return template.replace(/\$(\d)/g, (_, index: string) => list[Number(index) - 1] ?? "");
}

export function t(key: string, substitutions?: string | string[]): string {
  if (overrideMessages) {
    const template = overrideMessages[key];
    if (template !== undefined) return substitute(template, substitutions);
  }
  return browser.i18n.getMessage(key as never, substitutions);
}

export async function getLanguageOverride(): Promise<string> {
  try {
    const stored = await browser.storage.local.get(STORAGE_KEY);
    const value = stored?.[STORAGE_KEY];
    return typeof value === "string" && (value === "auto" || LANGUAGES.some(language => language.id === value)) ? value : "auto";
  } catch {
    return "auto";
  }
}

export async function setLanguageOverride(id: string): Promise<void> {
  if (id === "auto") await browser.storage.local.remove(STORAGE_KEY);
  else await browser.storage.local.set({ [STORAGE_KEY]: id });
}

/** Load the stored override (if any) before the first render so t() speaks it. */
export async function applyLanguageOverride(): Promise<void> {
  const id = await getLanguageOverride();
  if (id !== "auto") {
    try {
      // WXT types getURL() against known public paths only; the locale bundles are
      // looked up dynamically, so narrow the signature back to the WebExtension one.
      const url = (browser.runtime.getURL as (path: string) => string)(`/_locales/${id}/messages.json`);
      const data = JSON.parse(await (await fetch(url)).text()) as Record<string, { message: string }>;
      overrideMessages = Object.fromEntries(Object.entries(data).map(([key, value]) => [key, value.message]));
    } catch {
      overrideMessages = null;
    }
  }
  setDocumentLanguage(id !== "auto" ? id : undefined);
}

/** Match the languages actually shipped, including regional fallback for generic locales. */
export function setDocumentLanguage(override?: string): void {
  const locale = (override ?? browser.i18n.getUILanguage()).replaceAll("_", "-").toLowerCase();
  const language = locale.split("-")[0];
  document.documentElement.lang = ["es", "fr", "ru"].includes(language ?? "") ? language! :
    locale === "zh-cn" || locale === "zh" ? "zh-CN" :
    locale === "pt-br" ? "pt-BR" : "en";
}
