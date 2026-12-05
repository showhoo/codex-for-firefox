# Codex for Firefox (Español)

> Este archivo es la versión en español. Otros idiomas: [English](README.md) · [Français](README.fr.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [中文（简体）](README.zh-CN.md)

> Sitio oficial: [**tiwa.si**](https://tiwa.si/)

Conecta agentes de programación con IA — Codex, OpenCode, Claude Code, Qoder, WorkBuddy, ZCode o cualquier cliente MCP — a **tu Firefox real**: tus inicios de sesión, tus pestañas. El agente puede buscar en páginas, navegar, rellenar formularios, usar el teclado, tomar capturas de pantalla y reutilizar operaciones repetitivas gracias a la memoria de acciones local.

> **Sin afiliación, respaldo ni producción por parte de OpenAI, Mozilla o el proyecto OpenCode**. "Codex" y "Firefox" se usan solo para indicar los productos compatibles.

## Cómo funciona

Tres componentes locales, sin nube:

1. **Extensión de Firefox** (este repositorio) — perfiles, ciclo de vida de sesiones, confirmaciones de subida.
2. **Host nativo** (native messaging host) — proceso local con el que se comunica la extensión.
3. **Servidor / plugins MCP** — expone cuatro herramientas compactas al agente: `browser_run`, `browser_observe`, `browser_session`, `browser_finalize`.

En Firefox (y LibreWolf), la automatización de páginas usa el Remote Agent WebDriver BiDi del propio navegador, enlazado solo a loopback. Las pestañas que abre el agente quedan en un grupo de pestañas dedicado para que las revises. Los navegadores Chromium también son compatibles si la extensión se carga con IDs explícitos, pero este fork solo publica compilaciones para Firefox.

## Clientes compatibles

Además de Codex, OpenCode y Claude Code, este fork es compatible de forma nativa con **Qoder, WorkBuddy y ZCode**, los tres vía MCP estándar (registrando un servidor MCP que exponga las cuatro herramientas `browser_run`, etc.), al igual que la familia Claude:

| Cliente | Archivo de configuración | Integración |
|---|---|---|
| Codex | `~/.codex/config.toml` | TOML `mcp_servers` |
| OpenCode | `~/.config/opencode/opencode.json` | `plugins` / `mcp` |
| Claude Code / Desktop | `~/.claude.json` etc. | `mcpServers` |
| Qoder | `~/.qoder/mcp.json` | `mcpServers` (se puede sobrescribir con `QODER_CONFIG_DIR`) |
| WorkBuddy | `~/.workbuddy/mcp.json` | `mcpServers` |
| ZCode | `~/.zcode/cli/config.json` | `mcp.servers` (con `type:"stdio"`, sobrescribible con `ZCODE_CONFIG_DIR`) |

`setup --all` configura los clientes detectados; si la CLI de un cliente no está instalada o su archivo de configuración aún no existe (por ejemplo, al usar Qoder por primera vez), indícalos explícitamente con `--targets`:

```sh
bun src/cli/index.ts setup --targets qoder,workbuddy,zcode
```

Los iconos son gráficos neutrales originales que solo indican compatibilidad; las marcas pertenecen a sus respectivos propietarios; consulta [NOTICE](extension-src/public/images/harness/NOTICE.md).

## Funciones de la interfaz

La ventana emergente (popup) fue rediseñada por completo, lista para usar:

- **Tema claro / oscuro**: claro por defecto y cambia automáticamente al modo oscuro según el sistema; todos los colores usan tokens semánticos.
- **Selector de idioma de la interfaz**: 中文（简体）, English, Français, Español, Português (Brasil), Русский — por defecto sigue el idioma del navegador; se cambia y se guarda en «Idioma», dentro de los ajustes del popup, y surte efecto en todas las páginas (popup, página de bienvenida y confirmación de subida).
- **Gestión de sesiones**: selección del perfil del navegador, ciclo de vida de sesiones y confirmaciones de subida en una sola pantalla; las pestañas que abre el agente se agrupan en un grupo dedicado que puedes revisar o cerrar en cualquier momento.
- **Memoria de acciones**: guarda operaciones repetitivas como acciones locales y reprodúcelas con un clic.
- **Menú de ajustes**: diseño de tarjetas agrupadas con idioma de la interfaz, actualización, diagnóstico de conexión, gestión del almacenamiento y más.

## Requisitos

- Firefox **142+** (o LibreWolf con el Remote Agent expuesto)
- Node.js 24+ o Bun 1.1+ para el host nativo y la CLI

## Instalación (la versión firmada y la publicación en npm están en preparación; por ahora se ejecuta desde el código fuente)

```sh
git clone https://github.com/showhoo/codex-for-firefox
cd codex-for-firefox
bun install --frozen-lockfile --ignore-scripts
bun run zip:extension:firefox      # compila la extensión de Firefox + zip
bun run install:native-host        # registra com.codex.browser.plugin
bun src/cli/index.ts setup --all   # configura los agentes detectados
```

Carga la extensión compilada en Firefox (about:debugging → Load Temporary Add-on, o instalando en Developer Edition), reinicia tu agente de programación y elige el perfil de navegador que muestra el panel de la extensión.

Una vez publicado, funcionará la forma abreviada:

```sh
npx -y codex-for-firefox@latest setup --all
```

## Configuración del agente de Firefox

Firefox debe exponer su Remote Agent en loopback. Usa un perfil dedicado:

```sh
bun src/cli/index.ts firefox configure --profile PROFILE_ID --port 9223
"C:\Program Files\Mozilla Firefox\firefox.exe" --remote-debugging-port 9223 -P AUTOMATION_PROFILE
bun src/cli/index.ts firefox status --profile PROFILE_ID
```

El puerto de depuración solo debe enlazarse a loopback; otros programas locales pueden acceder a un Remote Agent activado, por eso se recomienda un perfil dedicado. Para desactivarlo: cierra el navegador por completo y reinícialo sin ese parámetro. Más detalles: [docs/firefox.md](docs/firefox.md), [docs/codex.md](docs/codex.md).

## Seguridad y privacidad

Prioridad local: sin telemetría, sin cuentas, sin conexiones externas. La asistencia de decisiones en la nube (TypeSafe/OpenRouter, con tu propia clave de API) está desactivada por defecto; compartir capturas de pantalla requiere una activación aparte. El contenido de las páginas que lee un agente va al proveedor del modelo de ese agente: así es un puente de automatización del navegador. Política completa: [docs/PRIVACY.md](docs/PRIVACY.md).

## Desarrollo

```sh
bun install --frozen-lockfile --ignore-scripts
bun run build:extension:firefox    # build WXT (-b firefox --mv3)
bun run check:firefox              # verificación de seguridad manifest/zip
node scripts/generate-icons.mjs --design E --out extension-src/public/images   # regenera los iconos (diseño actual: E "prism-spark")
bun test                           # suite completa
```

Ambos objetivos de navegador comparten el código WXT/React en `extension-src/`; la interfaz de doble tema y seis idiomas vive en `extension-src/entrypoints/popup/` (WXT/React) y `extension-src/i18n.ts`. Notas de arquitectura: [docs/](docs/).

Errores y preguntas: [Issues](https://github.com/showhoo/codex-for-firefox/issues).

## Licencia y atribuciones

Copyright (c) 2026 [Tiwa Labs (tiwa.si)](https://tiwa.si/) (Codex for Firefox). Este fork conserva y respeta el copyright original de `opencode-chromium` de Quindart (MIT). Los iconos de clientes de `extension-src/public/images/harness/` solo identifican productos de terceros compatibles y siguen siendo marcas de sus respectivos propietarios (ver [NOTICE](extension-src/public/images/harness/NOTICE.md)).

## Patrocinio

Este proyecto cuenta con el patrocinio de [chuangwit.com](https://www.chuangwit.com/) (河南创为铁路器材有限公司 — Henan Chuangwei Railway Equipment Co., Ltd.). Para equipamiento de catenaria ferroviaria, seccionadores, interruptores y otros productos o servicios, visita el sitio oficial.

<p>
  <a href="https://tiwa.si/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://tiwa.si/assets/brand/badge-maintained-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="https://tiwa.si/assets/brand/badge-maintained-light.svg">
      <img alt="Maintained by tiwa.si" src="https://tiwa.si/assets/brand/badge-maintained-dark.svg" height="28">
    </picture>
  </a>
</p>
