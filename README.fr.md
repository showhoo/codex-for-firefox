# Codex for Firefox (Français)

> Ce fichier est la version française. Autres langues : [English](README.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md) · [Русский](README.ru.md) · [中文（简体）](README.zh-CN.md)

> Site officiel : [**tiwa.si**](https://tiwa.si/)

Connectez vos agents de programmation IA — Codex, OpenCode, Claude Code, Qoder, WorkBuddy, ZCode ou tout client MCP — à **votre vrai Firefox** : vos sessions connectées, vos onglets. L'agent peut rechercher dans les pages, naviguer, remplir des formulaires, utiliser le clavier, prendre des captures d'écran et réutiliser des opérations répétitives grâce à la mémoire d'actions locale.

> **Ce projet n'est ni affilié à OpenAI, Mozilla ou au projet OpenCode, ni approuvé ou produit par eux**. « Codex » et « Firefox » ne servent qu'à indiquer les produits compatibles.

## Fonctionnement

Trois composants locaux, sans cloud :

1. **Extension Firefox** (ce dépôt) — profils, cycle de vie des sessions, confirmations d'upload.
2. **Hôte natif** (native messaging host) — processus local avec lequel l'extension communique.
3. **Serveur / plugins MCP** — expose quatre outils compacts à l'agent : `browser_run`, `browser_observe`, `browser_session`, `browser_finalize`.

Sur Firefox (et LibreWolf), l'automatisation des pages passe par le Remote Agent WebDriver BiDi du navigateur, lié uniquement à loopback. Les onglets ouverts par l'agent restent dans un groupe d'onglets dédié pour que vous puissiez les examiner. Les navigateurs Chromium sont également pris en charge si l'extension est chargée avec des IDs explicites, mais ce fork ne publie que des builds Firefox.

## Clients pris en charge

Outre Codex, OpenCode et Claude Code, ce fork prend en charge nativement **Qoder, WorkBuddy et ZCode**, tous connectés via MCP standard (en enregistrant un serveur MCP exposant les quatre outils `browser_run`, etc.), à l'instar de la famille Claude :

| Client | Fichier de configuration | Intégration |
|---|---|---|
| Codex | `~/.codex/config.toml` | TOML `mcp_servers` |
| OpenCode | `~/.config/opencode/opencode.json` | `plugins` / `mcp` |
| Claude Code / Desktop | `~/.claude.json` etc. | `mcpServers` |
| Qoder | `~/.qoder/mcp.json` | `mcpServers` (surcharge possible via `QODER_CONFIG_DIR`) |
| WorkBuddy | `~/.workbuddy/mcp.json` | `mcpServers` |
| ZCode | `~/.zcode/cli/config.json` | `mcp.servers` (avec `type:"stdio"`, surcharge via `ZCODE_CONFIG_DIR`) |

`setup --all` connecte les clients détectés ; si la CLI d'un client n'est pas installée ou si son fichier de configuration n'existe pas encore (par exemple à la première utilisation de Qoder), spécifiez-les explicitement avec `--targets` :

```sh
bun src/cli/index.ts setup --targets qoder,workbuddy,zcode
```

Les icônes sont des graphismes neutres originaux servant uniquement à indiquer la compatibilité ; les marques appartiennent à leurs propriétaires respectifs, voir [NOTICE](extension-src/public/images/harness/NOTICE.md).

## Fonctions de l'interface

La fenêtre du popup a été entièrement repensée, prête à l'emploi :

- **Thème clair / sombre** : clair par défaut, bascule automatiquement vers le mode sombre selon le système ; toutes les couleurs passent par des tokens sémantiques.
- **Sélecteur de langue de l'interface** : 中文（简体）, English, Français, Español, Português (Brasil), Русский — suit la langue du navigateur par défaut ; le choix se fait dans les paramètres du popup (« Langue »), est conservé et s'applique immédiatement à toutes les pages (popup, page de bienvenue, confirmation d'upload).
- **Gestion des sessions** : choix du profil du navigateur, cycle de vie des sessions et confirmations d'upload sur un seul écran ; les onglets ouverts par l'agent sont regroupés dans un groupe dédié, consultables ou fermables à tout moment.
- **Mémoire d'actions** : enregistrez les opérations répétitives en actions locales et rejouez-les en un clic.
- **Menu des paramètres** : mise en page en cartes groupées couvrant la langue de l'interface, le rafraîchissement, le diagnostic de connexion, la gestion du stockage, etc.

## Prérequis

- Firefox **142+** (ou LibreWolf exposant le Remote Agent)
- Node.js 24+ ou Bun 1.1+ pour l'hôte natif et la CLI

## Installation (version signée et publication npm en préparation ; exécution depuis les sources pour l'instant)

```sh
git clone https://github.com/showhoo/codex-for-firefox
cd codex-for-firefox
bun install --frozen-lockfile --ignore-scripts
bun run zip:extension:firefox      # construit l'extension Firefox + zip
bun run install:native-host        # enregistre com.codex.browser.plugin
bun src/cli/index.ts setup --all   # connecte les agents détectés
```

Chargez l'extension construite dans Firefox (about:debugging → Load Temporary Add-on, ou installation Developer Edition), puis redémarrez votre agent de programmation et choisissez le profil de navigateur affiché dans le panneau de l'extension.

Une fois publié, la forme abrégée fonctionnera :

```sh
npx -y codex-for-firefox@latest setup --all
```

## Configuration de l'agent Firefox

Firefox doit exposer son Remote Agent sur loopback. Utilisez un profil dédié :

```sh
bun src/cli/index.ts firefox configure --profile PROFILE_ID --port 9223
"C:\Program Files\Mozilla Firefox\firefox.exe" --remote-debugging-port 9223 -P AUTOMATION_PROFILE
bun src/cli/index.ts firefox status --profile PROFILE_ID
```

Le port de débogage doit rester lié à loopback ; d'autres programmes locaux peuvent atteindre un Remote Agent activé, d'où l'usage d'un profil dédié. Pour le désactiver : quittez complètement le navigateur puis relancez-le sans ce paramètre. Détails : [docs/firefox.md](docs/firefox.md), [docs/codex.md](docs/codex.md).

## Sécurité et vie privée

Conception locale d'abord : pas de télémétrie, pas de compte, aucune connexion sortante. L'assistance de décision cloud (TypeSafe/OpenRouter, avec votre propre clé API) est désactivée par défaut ; le partage de captures d'écran nécessite une activation distincte. Le contenu des pages lu par un agent transite vers le fournisseur de modèle de cet agent — c'est la nature même d'un pont d'automatisation de navigateur. Politique complète : [docs/PRIVACY.md](docs/PRIVACY.md).

## Développement

```sh
bun install --frozen-lockfile --ignore-scripts
bun run build:extension:firefox    # build WXT (-b firefox --mv3)
bun run check:firefox              # garde-fou manifest/zip
node scripts/generate-icons.mjs --design E --out extension-src/public/images   # régénère les icônes (design actuel : E « prism-spark »)
bun test                           # suite complète
```

Les deux cibles de navigateur partagent le code WXT/React de `extension-src/` ; l'interface bithème et six-langues vit dans `extension-src/entrypoints/popup/` (WXT/React) et `extension-src/i18n.ts`. Notes d'architecture : [docs/](docs/).

Bugs et questions : [Issues](https://github.com/showhoo/codex-for-firefox/issues).

## Licence et attributions

Copyright (c) 2026 [Tiwa Labs (tiwa.si)](https://tiwa.si/) (Codex for Firefox). Ce fork conserve et respecte le copyright amont de `opencode-chromium` de Quindart (MIT). Les icônes clients de `extension-src/public/images/harness/` servent uniquement à identifier des produits tiers compatibles et demeurent la propriété de leurs détenteurs respectifs (voir [NOTICE](extension-src/public/images/harness/NOTICE.md)).

## Soutien

Ce projet est soutenu par [chuangwit.com](https://www.chuangwit.com/) (河南创为铁路器材有限公司 — Henan Chuangwei Railway Equipment Co., Ltd.). Pour les équipements de caténaire ferroviaire, les sectionneurs, les interrupteurs et d'autres produits ou services, consultez le site officiel.

<p>
  <a href="https://tiwa.si/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://tiwa.si/assets/brand/badge-maintained-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="https://tiwa.si/assets/brand/badge-maintained-light.svg">
      <img alt="Maintained by tiwa.si" src="https://tiwa.si/assets/brand/badge-maintained-dark.svg" height="28">
    </picture>
  </a>
</p>
