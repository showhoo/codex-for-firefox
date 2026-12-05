# Codex for Firefox (Русский)

> Этот файл — русская версия. Другие языки: [English](README.md) · [Français](README.fr.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [中文（简体）](README.zh-CN.md)

> Официальный сайт: [**tiwa.si**](https://tiwa.si/)

Подключайте ИИ-агентов для программирования — Codex, OpenCode, Claude Code, Qoder, WorkBuddy, ZCode или любой MCP-клиент — к **настоящему Firefox**: вашим сессиям, вашим вкладкам. Агент может искать по страницам, переходить по ссылкам, заполнять формы, работать с клавиатурой, делать скриншоты и повторно использовать рутинные действия благодаря локальной памяти действий.

> **Проект не связан с OpenAI, Mozilla или проектом OpenCode, не одобрен ими и не создан ими**. Названия «Codex» и «Firefox» используются только для указания совместимых продуктов.

## Как это работает

Три локальных компонента, без облака:

1. **Расширение Firefox** (этот репозиторий) — профили, жизненный цикл сессий, подтверждение загрузок.
2. **Нативный хост** (native messaging host) — локальный процесс, с которым общается расширение.
3. **MCP-сервер / плагины** — предоставляет агенту четыре компактных инструмента: `browser_run`, `browser_observe`, `browser_session`, `browser_finalize`.

В Firefox (и LibreWolf) автоматизация страниц идёт через встроенный WebDriver BiDi Remote Agent браузера, привязанный только к loopback. Вкладки, открытые агентом, остаются в отдельной группе вкладок, чтобы вы могли их проверить. Браузеры на Chromium тоже поддерживаются при загрузке расширения с явными ID, но этот форк публикует только сборки для Firefox.

## Поддерживаемые клиенты

Помимо Codex, OpenCode и Claude Code, этот форк нативно поддерживает **Qoder, WorkBuddy и ZCode** — все через стандартный MCP (регистрация MCP-сервера с четырьмя инструментами `browser_run` и т.д.), как и семейство Claude:

| Клиент | Файл конфигурации | Способ подключения |
|---|---|---|
| Codex | `~/.codex/config.toml` | TOML `mcp_servers` |
| OpenCode | `~/.config/opencode/opencode.json` | `plugins` / `mcp` |
| Claude Code / Desktop | `~/.claude.json` и др. | `mcpServers` |
| Qoder | `~/.qoder/mcp.json` | `mcpServers` (можно переопределить через `QODER_CONFIG_DIR`) |
| WorkBuddy | `~/.workbuddy/mcp.json` | `mcpServers` |
| ZCode | `~/.zcode/cli/config.json` | `mcp.servers` (с `type:"stdio"`, переопределяется через `ZCODE_CONFIG_DIR`) |

`setup --all` подключает обнаруженные клиенты; если CLI клиента не установлен или файл конфигурации ещё не существует (например, при первом использовании Qoder), укажите их явно через `--targets`:

```sh
bun src/cli/index.ts setup --targets qoder,workbuddy,zcode
```

Иконки — оригинальные нейтральные изображения, служащие только для обозначения совместимости; товарные знаки принадлежат их владельцам, см. [NOTICE](extension-src/public/images/harness/NOTICE.md).

## Возможности интерфейса

Попап полностью переработан и готов к работе:

- **Светлая / тёмная темы**: по умолчанию светлая, автоматически переключается на тёмную вместе с системой; все цвета заданы семантическими токенами.
- **Выбор языка интерфейса**: 中文（简体）, English, Français, Español, Português (Brasil), Русский — по умолчанию следует языку браузера; переключается и сохраняется в настройках попапа («Язык») и действует во всех страницах (попап, страница приветствия, подтверждение загрузки).
- **Управление сессиями**: выбор профиля браузера, жизненный цикл сессий и подтверждение загрузок на одном экране; вкладки агента собираются в отдельную группу, которую можно проверить или закрыть в любой момент.
- **Память действий**: сохраняйте повторяющиеся операции как локальные действия и воспроизводите их одним кликом.
- **Меню настроек**: карточная группировка — язык интерфейса, обновление, диагностика соединения, управление хранилищем и другое.

## Требования

- Firefox **142+** (или LibreWolf с открытым Remote Agent)
- Node.js 24+ или Bun 1.1+ для нативного хоста и CLI

## Установка (подписанная версия и публикация в npm готовятся; пока запуск из исходников)

```sh
git clone https://github.com/showhoo/codex-for-firefox
cd codex-for-firefox
bun install --frozen-lockfile --ignore-scripts
bun run zip:extension:firefox      # собирает расширение Firefox + zip
bun run install:native-host        # регистрирует com.codex.browser.plugin
bun src/cli/index.ts setup --all   # подключает обнаруженных агентов
```

Загрузите собранное расширение в Firefox (about:debugging → Load Temporary Add-on или установка в Developer Edition), перезапустите своего агента и выберите профиль браузера в панели расширения.

После публикации заработает сокращённый вариант:

```sh
npx -y codex-for-firefox@latest setup --all
```

## Настройка агента Firefox

Firefox должен открывать Remote Agent на loopback. Используйте отдельный профиль:

```sh
bun src/cli/index.ts firefox configure --profile PROFILE_ID --port 9223
"C:\Program Files\Mozilla Firefox\firefox.exe" --remote-debugging-port 9223 -P AUTOMATION_PROFILE
bun src/cli/index.ts firefox status --profile PROFILE_ID
```

Порт отладки привязывайте только к loopback; другие локальные программы тоже могут получить доступ к включённому Remote Agent, поэтому рекомендуется отдельный профиль. Отключение: полностью закройте браузер и перезапустите без этого параметра. Подробности: [docs/firefox.md](docs/firefox.md), [docs/codex.md](docs/codex.md).

## Безопасность и приватность

Локальность прежде всего: без телеметрии, без аккаунтов, без внешних подключений. Облачная помощь в принятии решений (TypeSafe/OpenRouter, свой API-ключ) по умолчанию выключена; совместное использование скриншотов включается отдельно. Содержимое страниц, которое читает агент, уходит к поставщику модели этого агента — так устроен любой мост автоматизации браузера. Полная политика: [docs/PRIVACY.md](docs/PRIVACY.md).

## Разработка

```sh
bun install --frozen-lockfile --ignore-scripts
bun run build:extension:firefox    # сборка WXT (-b firefox --mv3)
bun run check:firefox              # проверка безопасности manifest/zip
node scripts/generate-icons.mjs --design E --out extension-src/public/images   # перегенерация иконок (текущий дизайн: E «prism-spark»)
bun test                           # полный набор тестов
```

Обе браузерные цели используют общий код WXT/React в `extension-src/`; интерфейс с двумя темами и шестью языками находится в `extension-src/entrypoints/popup/` (WXT/React) и `extension-src/i18n.ts`. Заметки по архитектуре: [docs/](docs/).

Ошибки и вопросы: [Issues](https://github.com/showhoo/codex-for-firefox/issues).

## Лицензия и упоминания

Copyright (c) 2026 [Tiwa Labs (tiwa.si)](https://tiwa.si/) (Codex for Firefox). Форк сохраняет и уважает авторские права исходного проекта `opencode-chromium` от Quindart (MIT). Иконки клиентов в `extension-src/public/images/harness/` служат только для обозначения совместимых сторонних продуктов и остаются товарными знаками их владельцев (см. [NOTICE](extension-src/public/images/harness/NOTICE.md)).

## Спонсор

Проект поддержан [chuangwit.com](https://www.chuangwit.com/) (河南创为铁路器材有限公司 — Henan Chuangwei Railway Equipment Co., Ltd.). За оборудованием контактной сети железных дорог, секционными изоляторами, разъединителями и другой продукцией или услугами обращайтесь на официальный сайт.

<p>
  <a href="https://tiwa.si/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://tiwa.si/assets/brand/badge-maintained-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="https://tiwa.si/assets/brand/badge-maintained-light.svg">
      <img alt="Maintained by tiwa.si" src="https://tiwa.si/assets/brand/badge-maintained-dark.svg" height="28">
    </picture>
  </a>
</p>
