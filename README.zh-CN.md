# Codex for Firefox(中文说明)

> 本文件为中文副文档,英文主文档见 [README.md](README.md)。

把 AI 编程代理(Codex、OpenCode、Claude Code 或任意 MCP 客户端)接入**你真实的 Firefox**:你的登录态、你的标签页。代理可以搜索页面、导航、填表单、键盘操作、截图,并可用本地动作记忆复用重复操作。

> **本项目是 [opencode-chromium](https://github.com/Quindart-com/opencode-chromium) v2.0.5(MIT)的独立社区 fork**,改名并聚焦 Firefox。
> **与 OpenAI、Mozilla、OpenCode 项目均无关联,也未获其认可**。"Codex"与"Firefox"仅用于表示兼容的产品。

## 工作原理

三个本地组件,无需云端:

1. **Firefox 扩展**(本仓库)——配置文件、会话生命周期、上传确认。
2. **本地原生宿主**(native messaging host)——扩展与之通信的本地进程。
3. **MCP 服务器/插件**——向代理暴露四个精简工具:`browser_run`、`browser_observe`、`browser_session`、`browser_finalize`。

Firefox(及 LibreWolf)的页面自动化走浏览器自带的 WebDriver BiDi Remote Agent,仅绑定回环地址。代理开启的标签页保留在专用标签组里供你审查。Chromium 系浏览器在显式指定扩展 ID 时也可支持,但本 fork 只发布 Firefox 构建。

## 环境要求

- Firefox **140+**(或暴露 Remote Agent 的 LibreWolf)
- 原生宿主与 CLI 需要 Node.js 24+ 或 Bun 1.1+

## 安装(签名版与 npm 发布准备中,当前从源码运行)

```sh
git clone https://github.com/showhoo/codex-for-firefox
cd codex-for-firefox
bun install --frozen-lockfile --ignore-scripts
bun run zip:extension:firefox      # 构建 Firefox 扩展 + zip
bun run install:native-host        # 注册 com.codex.browser.plugin
bun src/cli/index.ts setup --all   # 接入检测到的代理客户端
```

在 Firefox 中加载构建产物(about:debugging → 临时载入附加组件,或开发者版安装),然后重启你的编程代理,在扩展面板里选择浏览器配置文件。

## Firefox 代理配置

Firefox 需在回环地址暴露 Remote Agent,建议使用专用配置文件:

```sh
bun src/cli/index.ts firefox configure --profile PROFILE_ID --port 9223
"C:\Program Files\Mozilla Firefox\firefox.exe" --remote-debugging-port 9223 -P AUTOMATION_PROFILE
bun src/cli/index.ts firefox status --profile PROFILE_ID
```

调试端口只准绑回环;其他本地程序也能访问已开启的 Remote Agent,故推荐专用配置文件。关闭方式:完全退出浏览器后不带该参数重启。详见 [docs/firefox.md](docs/firefox.md)、[docs/codex.md](docs/codex.md)。

## 安全与隐私

本地优先:无遥测、无账号、不回连。云端决策辅助(TypeSafe/OpenRouter,自备 API key)默认关闭;截图共享需单独开启。代理读到的页面内容会流向该代理背后的模型厂商——浏览器自动化桥接工具的本质如此。完整政策:[docs/PRIVACY.md](docs/PRIVACY.md)。

## 许可与署名

MIT,见 [LICENSE](LICENSE)。本 fork 保留并尊重上游 opencode-chromium(Quindart)的版权。应用图标为由 `scripts/generate-icons.mjs` 生成的原创图形。`extension-src/public/images/harness/` 内的客户端图标仅用于标识兼容的第三方产品,商标归各自所有者(见 [NOTICE](extension-src/public/images/harness/NOTICE.md))。
