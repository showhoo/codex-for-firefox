# Codex for Firefox (Português do Brasil)

> Este arquivo é a versão em português do Brasil. Outros idiomas: [English](README.md) · [Français](README.fr.md) · [Español](README.es.md) · [Русский](README.ru.md) · [中文（简体）](README.zh-CN.md)

> Site oficial: [**tiwa.si**](https://tiwa.si/)

Conecte agentes de programação com IA — Codex, OpenCode, Claude Code, Qoder, WorkBuddy, ZCode ou qualquer cliente MCP — ao **seu Firefox de verdade**: seus logins, suas abas. O agente pode pesquisar em páginas, navegar, preencher formulários, usar o teclado, tirar capturas de tela e reutilizar operações repetitivas com a memória de ações local.

> **Sem afiliação, endosso ou produção pela OpenAI, Mozilla ou pelo projeto OpenCode**. "Codex" e "Firefox" são usados apenas para indicar os produtos compatíveis.

## Como funciona

Três componentes locais, sem nuvem:

1. **Extensão Firefox** (este repositório) — perfis, ciclo de vida de sessões, confirmações de upload.
2. **Host nativo** (native messaging host) — processo local com o qual a extensão se comunica.
3. **Servidor / plugins MCP** — expõe quatro ferramentas compactas ao agente: `browser_run`, `browser_observe`, `browser_session`, `browser_finalize`.

No Firefox (e LibreWolf), a automação de páginas usa o Remote Agent WebDriver BiDi do próprio navegador, vinculado apenas ao loopback. As abas abertas pelo agente ficam em um grupo de abas dedicado para você revisar. Navegadores Chromium também são compatíveis quando a extensão é carregada com IDs explícitos, mas este fork publica apenas builds para Firefox.

## Clientes suportados

Além de Codex, OpenCode e Claude Code, este fork suporta nativamente **Qoder, WorkBuddy e ZCode**, todos via MCP padrão (registrando um servidor MCP que expõe as quatro ferramentas `browser_run`, etc.), da mesma forma que a família Claude:

| Cliente | Arquivo de configuração | Integração |
|---|---|---|
| Codex | `~/.codex/config.toml` | TOML `mcp_servers` |
| OpenCode | `~/.config/opencode/opencode.json` | `plugins` / `mcp` |
| Claude Code / Desktop | `~/.claude.json` etc. | `mcpServers` |
| Qoder | `~/.qoder/mcp.json` | `mcpServers` (pode sobrescrever com `QODER_CONFIG_DIR`) |
| WorkBuddy | `~/.workbuddy/mcp.json` | `mcpServers` |
| ZCode | `~/.zcode/cli/config.json` | `mcp.servers` (com `type:"stdio"`, sobrescrevível com `ZCODE_CONFIG_DIR`) |

`setup --all` configura os clientes detectados; se a CLI de um cliente não estiver instalada ou o arquivo de configuração ainda não existir (por exemplo, ao usar o Qoder pela primeira vez), especifique-os explicitamente com `--targets`:

```sh
bun src/cli/index.ts setup --targets qoder,workbuddy,zcode
```

Os ícones são gráficos neutros originais que servem apenas para indicar compatibilidade; as marcas pertencem aos respectivos proprietários; consulte [NOTICE](extension-src/public/images/harness/NOTICE.md).

## Recursos da interface

O popup foi totalmente redesenhado, pronto para uso:

- **Tema claro / escuro**: claro por padrão e alterna automaticamente para o modo escuro conforme o sistema; todas as cores usam tokens semânticos.
- **Seletor de idioma da interface**: 中文（简体）, English, Français, Español, Português (Brasil), Русский — por padrão segue o idioma do navegador; altere e salve em «Idioma», nas configurações do popup; vale para todas as páginas (popup, página de boas-vindas e confirmação de upload).
- **Gerenciamento de sessões**: escolha do perfil do navegador, ciclo de vida de sessões e confirmações de upload em uma única tela; as abas abertas pelo agente ficam em um grupo dedicado que você pode revisar ou fechar a qualquer momento.
- **Memória de ações**: salve operações repetitivas como ações locais e reproduza-as com um clique.
- **Menu de configurações**: layout de cartões agrupados com idioma da interface, atualização, diagnóstico de conexão, gerenciamento de armazenamento e mais.

## Requisitos

- Firefox **142+** (ou LibreWolf expondo o Remote Agent)
- Node.js 24+ ou Bun 1.1+ para o host nativo e a CLI

## Instalação (a versão assinada e a publicação no npm estão em preparação; por enquanto, execute a partir do código-fonte)

```sh
git clone https://github.com/showhoo/codex-for-firefox
cd codex-for-firefox
bun install --frozen-lockfile --ignore-scripts
bun run zip:extension:firefox      # compila a extensão Firefox + zip
bun run install:native-host        # registra com.codex.browser.plugin
bun src/cli/index.ts setup --all   # configura os agentes detectados
```

Carregue a extensão compilada no Firefox (about:debugging → Load Temporary Add-on, ou instalação na Developer Edition), reinicie seu agente de programação e escolha o perfil do navegador exibido no painel da extensão.

Depois de publicado, a forma abreviada funcionará:

```sh
npx -y codex-for-firefox@latest setup --all
```

## Configuração do agente do Firefox

O Firefox precisa expor o Remote Agent no loopback. Use um perfil dedicado:

```sh
bun src/cli/index.ts firefox configure --profile PROFILE_ID --port 9223
"C:\Program Files\Mozilla Firefox\firefox.exe" --remote-debugging-port 9223 -P AUTOMATION_PROFILE
bun src/cli/index.ts firefox status --profile PROFILE_ID
```

A porta de depuração deve ficar vinculada apenas ao loopback; outros programas locais podem acessar um Remote Agent ativado, por isso recomenda-se um perfil dedicado. Para desativar: encerre totalmente o navegador e reinicie sem o parâmetro. Detalhes: [docs/firefox.md](docs/firefox.md), [docs/codex.md](docs/codex.md).

## Segurança e privacidade

Local em primeiro lugar: sem telemetria, sem contas, sem conexões externas. A assistência de decisão na nuvem (TypeSafe/OpenRouter, com sua própria chave de API) fica desativada por padrão; o compartilhamento de capturas de tela exige uma ativação separada. O conteúdo das páginas lido por um agente vai para o provedor de modelo desse agente — é a natureza de uma ponte de automação de navegador. Política completa: [docs/PRIVACY.md](docs/PRIVACY.md).

## Desenvolvimento

```sh
bun install --frozen-lockfile --ignore-scripts
bun run build:extension:firefox    # build WXT (-b firefox --mv3)
bun run check:firefox              # verificação de segurança manifest/zip
node scripts/generate-icons.mjs --design E --out extension-src/public/images   # regenera os ícones (design atual: E "prism-spark")
bun test                           # suite completa
```

Os dois destinos de navegador compartilham o código WXT/React em `extension-src/`; a interface com dois temas e seis idiomas fica em `extension-src/entrypoints/popup/` (WXT/React) e `extension-src/i18n.ts`. Notas de arquitetura: [docs/](docs/).

Bugs e dúvidas: [Issues](https://github.com/showhoo/codex-for-firefox/issues).

## Licença e atribuições

Copyright (c) 2026 [Tiwa Labs (tiwa.si)](https://tiwa.si/) (Codex for Firefox). Este fork mantém e respeita o copyright original do `opencode-chromium` da Quindart (MIT). Os ícones de clientes em `extension-src/public/images/harness/` servem apenas para identificar produtos de terceiros compatíveis e permanecem marcas de seus respectivos proprietários (ver [NOTICE](extension-src/public/images/harness/NOTICE.md)).

## Patrocínio

Este projeto é patrocinado pela [chuangwit.com](https://www.chuangwit.com/) (河南创为铁路器材有限公司 — Henan Chuangwei Railway Equipment Co., Ltd.). Para equipamentos de catenária ferroviária, seccionadores, interruptores e outros produtos ou serviços, visite o site oficial.

<p>
  <a href="https://tiwa.si/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://tiwa.si/assets/brand/badge-maintained-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="https://tiwa.si/assets/brand/badge-maintained-light.svg">
      <img alt="Maintained by tiwa.si" src="https://tiwa.si/assets/brand/badge-maintained-dark.svg" height="28">
    </picture>
  </a>
</p>
