# Codex for Firefox（中文说明）

> 本文件为中文副文档。其他语言：[English](README.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md)

> 官网：[**tiwa.si**](https://tiwa.si/)

把 AI 编程代理（Codex、OpenCode、Claude Code、Qoder、WorkBuddy、ZCode 或任意 MCP 客户端）接入**你真实的 Firefox**：你的登录态、你的标签页。代理可以搜索页面、导航、填表单、键盘操作、截图，并可用本地动作记忆复用重复操作。

> **与 OpenAI、Mozilla、OpenCode 项目均无关联，也未获其认可**。"Codex"与"Firefox"仅用于表示兼容的产品。

## 工作原理

三个本地组件，无需云端：

1. **Firefox 扩展**（本仓库）——配置文件、会话生命周期、上传确认。
2. **本地原生宿主**（native messaging host）——扩展与之通信的本地进程。
3. **MCP 服务器/插件**——向代理暴露四个精简工具：`browser_run`、`browser_observe`、`browser_session`、`browser_finalize`。

Firefox（及 LibreWolf）的页面自动化走浏览器自带的 WebDriver BiDi Remote Agent，仅绑定回环地址。代理开启的标签页保留在专用标签组里供你审查。Chromium 系浏览器在显式指定扩展 ID 时也可支持，但本 fork 只发布 Firefox 构建。

## 支持的客户端

除 Codex、OpenCode、Claude Code 外，本 fork 还原生支持 **Qoder、WorkBuddy、ZCode**，三者均以标准 MCP 方式接入（注册一个暴露 `browser_run` 等四个工具的 MCP server），与 Claude 系列同构：

| 客户端 | 配置文件 | 接入方式 |
|---|---|---|
| Codex | `~/.codex/config.toml` | TOML `mcp_servers` |
| OpenCode | `~/.config/opencode/opencode.json` | `plugins` / `mcp` |
| Claude Code / Desktop | `~/.claude.json` 等 | `mcpServers` |
| Qoder | `~/.qoder/mcp.json` | `mcpServers`（可用 `QODER_CONFIG_DIR` 覆盖） |
| WorkBuddy | `~/.workbuddy/mcp.json` | `mcpServers` |
| ZCode | `~/.zcode/cli/config.json` | `mcp.servers`（带 `type:"stdio"`，可用 `ZCODE_CONFIG_DIR` 覆盖） |

`setup --all` 会接入检测到的客户端；若某客户端未装 CLI 或配置文件尚不存在（如首次使用 Qoder），用 `--targets` 显式指定即可：

```sh
bun src/cli/index.ts setup --targets qoder,workbuddy,zcode
```

图标为原创中性占位图形，仅用于标识兼容；商标归各自所有者，详见 [NOTICE](extension-src/public/images/harness/NOTICE.md)。

## 界面功能

扩展弹窗经过完整重设计，开箱即用：

- **浅色 / 深色双主题**：默认浅色界面，跟随系统自动切换深色，全部配色走语义化 token。
- **界面语言可选**：支持中文（简体）、English、Français、Español、Português (Brasil)、Русский 六种语言，默认自动跟随浏览器语言，在弹窗设置的「界面语言」中切换后持久保存，全部页面（弹窗、欢迎页、上传确认页）即时生效。
- **会话管理**：浏览器配置文件选择、会话生命周期、上传确认一屏完成；代理开启的标签页收纳在专用标签组，随时可审查或关闭。
- **动作记忆**：重复操作可保存为本地动作，下次一键复用。
- **设置菜单**：分组卡片式布局，涵盖界面语言、刷新、连接诊断、存储管理等。

## 环境要求

- Firefox **142+**（或暴露 Remote Agent 的 LibreWolf）
- 原生宿主与 CLI 需要 Node.js 24+ 或 Bun 1.1+

## 安装（签名版与 npm 发布准备中，当前从源码运行）

```sh
git clone https://github.com/showhoo/codex-for-firefox
cd codex-for-firefox
bun install --frozen-lockfile --ignore-scripts
bun run zip:extension:firefox      # 构建 Firefox 扩展 + zip
bun run install:native-host        # 注册 com.codex.browser.plugin
bun src/cli/index.ts setup --all   # 接入检测到的代理客户端
```

在 Firefox 中加载构建产物（about:debugging → 临时载入附加组件，或开发者版安装），然后重启你的编程代理，在扩展面板里选择浏览器配置文件。

发布后可直接用简写命令：

```sh
npx -y codex-for-firefox@latest setup --all
```

## Firefox 代理配置

Firefox 需在回环地址暴露 Remote Agent，建议使用专用配置文件：

```sh
bun src/cli/index.ts firefox configure --profile PROFILE_ID --port 9223
"C:\Program Files\Mozilla Firefox\firefox.exe" --remote-debugging-port 9223 -P AUTOMATION_PROFILE
bun src/cli/index.ts firefox status --profile PROFILE_ID
```

调试端口只准绑回环；其他本地程序也能访问已开启的 Remote Agent，故推荐专用配置文件。关闭方式：完全退出浏览器后不带该参数重启。详见 [docs/firefox.md](docs/firefox.md)、[docs/codex.md](docs/codex.md)。

## 安全与隐私

本地优先：无遥测、无账号、不回连。云端决策辅助（TypeSafe/OpenRouter，自备 API key）默认关闭；截图共享需单独开启。代理读到的页面内容会流向该代理背后的模型厂商——浏览器自动化桥接工具的本质如此。完整政策：[docs/PRIVACY.md](docs/PRIVACY.md)。

## 开发

```sh
bun install --frozen-lockfile --ignore-scripts
bun run build:extension:firefox    # WXT 构建（-b firefox --mv3）
bun run check:firefox              # manifest/zip 安全门
node scripts/generate-icons.mjs --design E --out extension-src/public/images   # 重新生成图标（现行定稿：E「prism-spark」）
bun test                           # 全套测试
```

两个浏览器目标共用 `extension-src/` 下的 WXT/React 源码；双主题与六语言界面由 `extension-src/entrypoints/popup/`（WXT/React）与 `extension-src/i18n.ts` 实现。架构说明见 [docs/](docs/)。

问题与反馈：[Issues](https://github.com/showhoo/codex-for-firefox/issues)。

## 许可与署名

Tiwa Labs (tiwa.si) codex-firefox 版权所有（Copyright (c) 2026 [Tiwa Labs (tiwa.si)](https://tiwa.si/)）。本 fork 保留并尊重上游 Quindart `opencode-chromium`（MIT）的版权。`extension-src/public/images/harness/` 内的客户端图标仅用于标识兼容的第三方产品，商标归各自所有者（见 [NOTICE](extension-src/public/images/harness/NOTICE.md)）。

## 赞助

本项目由 [chuangwit.com](https://www.chuangwit.com/)（河南创为铁路器材有限公司）赞助支持。如需铁路接触网器材、分段绝缘器与隔离开关等产品与服务，欢迎访问官网了解。

<p>
  <a href="https://tiwa.si/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://tiwa.si/assets/brand/badge-maintained-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="https://tiwa.si/assets/brand/badge-maintained-light.svg">
      <img alt="Maintained by tiwa.si" src="https://tiwa.si/assets/brand/badge-maintained-dark.svg" height="28">
    </picture>
  </a>
</p>
