# Firefox and LibreWolf

The Firefox MV3 add-on shares the Chromium popup and session lifecycle. Its stable identity is `codex-for-firefox@showhoo.com`. Native messaging uses Mozilla's `allowed_extensions`; Chromium keeps its own `allowed_origins`.

## Guided setup

Install the signed add-on and run `npx -y codex-for-firefox@latest setup --all`. Setup registers the Firefox native host, creates a Firefox automation launcher (`launch-firefox.cmd` / `.command` / `.sh` and Start Menu / desktop shortcut) with `--remote-debugging-port 9223`, and wires up detected coding agents.

**Zero-config auto-discovery:** You do **not** need to copy a Profile ID or manually run `firefox configure`. When Firefox runs with `--remote-debugging-port` (via the generated launcher, CLI, or the **Restart Firefox to enable** button in the extension popup), the native host automatically discovers the loopback WebDriver BiDi port, verifies it against your active browser tab using a one-time random marker, and saves the binding automatically.

Helpful commands:

```sh
npx -y codex-for-firefox@latest firefox status   # Inspect active profiles and discovered ports
npx -y codex-for-firefox@latest firefox launch   # Launch Firefox with remote debugging enabled
npx -y codex-for-firefox@latest firefox auto     # Auto-bind an already-running BiDi port
```

Advanced manual override (optional): if you want to pin a custom port for a specific profile ID:

```sh
npx -y codex-for-firefox@latest firefox configure --profile PROFILE_ID --port 9223
npx -y codex-for-firefox@latest firefox status --profile PROFILE_ID
```

Firefox binds its Remote Agent to loopback by default. The plugin accepts only `ws://127.0.0.1:PORT/session`, and verifies a random marker in the selected extension tab before associating it with a BiDi context. Matching URLs alone cannot claim a tab. A wrong profile, missing port, or unavailable agent produces an actionable setup prompt (or a 1-click restart button in the extension popup). Manual `configure` does not restart or terminate an occupied browser unless you explicitly trigger `firefox launch --restart` or click the popup restart button.

The remote port is a local automation boundary. Other local programs can connect to it; use a dedicated profile when appropriate and close that browser when finished. Do not expose the port or use remote host flags. [Mozilla Remote Agent security](https://firefox-source-docs.mozilla.org/remote/Security.html).

## Capabilities

Core browsing uses WebDriver BiDi for trusted pointer/keyboard input, evaluation, navigation, screenshots, dialogs, and approved file inputs. Extension session ownership still controls admission and finalization. Native groups are used where supported; ownership bookkeeping applies otherwise. Raw CDP, Chromium traces, and capabilities the Firefox backend does not implement return an explicit unsupported result. PNG and JPEG screenshots are supported; WebP is unavailable on Firefox.

Windows, macOS, and Linux discovery includes Firefox and LibreWolf. Firefox 142+ is required. LibreWolf privacy settings may disable its Remote Agent; the health check reports this rather than silently changing preferences. No Android setup is provided. See release verification notes for the browsers and flows actually exercised.

Download observations are limited to the current session's controlled tabs. The
backend detects support for attributed download events: Firefox 144 introduced
download starts, and Firefox 145 added completion and cancellation. Earlier
versions can still browse, but download observations explicitly identify the
unsupported lifecycle states. Unrelated browser downloads are never used as a
fallback. Update Firefox or LibreWolf to get full download lifecycle reporting.
Observed URLs omit credentials, query strings, and fragments, and filenames omit
local directory paths. [Firefox 144 WebDriver changes](https://fxdx.dev/firefox-webdriver-newsletter-144/)
· [Firefox 145 WebDriver changes](https://fxdx.dev/firefox-webdriver-newsletter-145/).

## Reproducible build and listed releases

Use Bun 1.3.6, the committed lockfile, and the repository version being submitted:

```sh
bun install --frozen-lockfile --ignore-scripts
bun run zip:extension:firefox
bun run check:firefox
bun run firefox:submit -- --dry-run
```

Both extension builds apply `scripts/patch-react-innerhtml.js` after WXT compiles. React DOM contains two dynamic `innerHTML` assignments in its `dangerouslySetInnerHTML` handler; this project never uses that prop (there is no `innerHTML` in `extension-src/`), so the build rewrites both to `replaceChildren()` with nodes parsed by `DOMParser`. The transform is idempotent and fails loudly if React's minified output changes. `bun run check:firefox` verifies the patch is present and requires zero validator warnings, so a newly introduced unsafe assignment cannot ship.

The Firefox workflow validates pull requests without publishing. On a forward version bump reaching master, it uploads a listed AMO version with source and build instructions. Repository secrets `WEB_EXT_API_KEY` (issuer) and `WEB_EXT_API_SECRET` authenticate publication. Credentials never belong in committed files or release notes.

The workflow retains the archive, source archive, and returned signed artifacts. Before uploading it checks for an existing version to avoid duplicate retries. Submission and publication are different states: a successful upload can be pending Mozilla review. The npm release does not imply that AMO has approved the add-on.

[Native manifest contract](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/Native_manifests) · [web-ext publishing reference](https://extensionworkshop.com/documentation/develop/web-ext-command-reference/).
