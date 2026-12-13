# CLAUDE.md — Project Root

## What this is

A WordPress development environment running in Docker. The Docker stack is for local development only, and the repo has no production compose file, image build, or deploy script. The theme and plugin source live in `wp-content/`. WordPress core is mounted read-only from `./wordpress/` (not committed — pulled via Composer or downloaded separately).

## Maintaining & updating

Updating dependencies, Docker images, or WordPress? Follow **[MAINTENANCE.md](MAINTENANCE.md)** — the runbook covering pnpm, Composer, the `light-cli` and `core-wp-wordpress` images, WordPress, and base images, plus the SemVer/changelog discipline and the project-specific gotchas (`frozenLockfile`, `minimumReleaseAge`, Corepack pinning, the WordPress core bind-mount, the nginx healthcheck, etc.).

## Docker stack (`compose.yml`)

| Service | Image | Purpose | Ports |
|---|---|---|---|
| `nginx` | `nginx:1.31-alpine` | Reverse proxy + static file serving | 80 |
| `wordpress` | `digitalblake/core-wp-wordpress:php8.4-latest` | PHP-FPM 8.4 + XDebug (Alpine) | — |
| `db` | `mariadb:12.3` | Database | 3306 (localhost only) |
| `phpmyadmin` | `phpmyadmin` | DB GUI | 8000 (localhost only) |
| `cli_tools` | `digitalblake/light-cli:6.9.0` | Node/pnpm/PHP CLI tools | — |

**Start everything:** `docker compose up -d`

**Enter the CLI container for build commands:**
```sh
docker compose exec cli_tools zsh
```

## Pre-commit hooks

Lint checks run automatically before each commit. Activate once per clone:

```sh
git config core.hooksPath .githooks
```

The hook (`.githooks/pre-commit`) runs phpcs on staged PHP files, eslint on staged JS files, and stylelint on staged SCSS files. It runs them inside `cli_tools` so that no package from `node_modules` or `vendor` runs on the host, and it uses the running `cli_tools` container or starts a one-off container with `docker compose run` when the stack is down. It needs Docker, and it needs `composer install` and `pnpm install` to have been run inside `cli_tools` first.

## Environment variables

Credentials live in `.env` (gitignored). Copy `.env-example` and fill in values. Never commit `.env`.

## Vendor / Composer

PHP dependencies (PHPCS, WordPress Coding Standards, PHPCompatibility) are managed by Composer. The vendor directory lives at `wp-content/vendor/`, so from the theme directory the path is `../../vendor/bin/phpcs`.

PHPCS `installed_paths` for WordPress and PHPCompatibility standards is configured inside the `cli_tools` container. Running PHPCS locally requires those standards to be configured globally on your machine.

## XDebug

The `digitalblake/core-wp-wordpress` image installs XDebug 3 and loads it through `docker-php-ext-xdebug.ini`. `docker/wordpress/xdebug.ini` holds the settings only and must not add a `zend_extension` line, because PHP then warns that XDebug is already loaded. It connects back to the host on port 9003. The VSCode "Listen for XDebug" launch configuration in `.vscode/launch.json` is pre-configured.

XDebug defaults to `off`. `compose.yml` passes `XDEBUG_MODE` from `.env` (`${XDEBUG_MODE:-off}`), so set `XDEBUG_MODE=debug` in `.env` and recreate the `wordpress` container to start debugging.

## Path mappings (for debugging / reference)

| Host | Container (`wordpress`) |
|---|---|
| `./wp-content` | `/var/www/html/wp-content` |
| `./wordpress` | `/var/www/html` |

## Theme Architecture

```
wp-content/themes/core-wp/
├── assets/               # Compiled output (git-ignored)
├── parts/                # Block template parts (header, footer)
├── patterns/             # Registered block patterns
├── templates/            # Block templates (FSE — replaces PHP hierarchy)
├── theme_components/     # Source files (sass/, js/, images/, fonts/, icons/)
├── theme.json            # Global styles: color palette, layout, typography
├── functions.php
└── package.json
```

Global styles (colors, layout, font scale) live in `theme.json`, not `functions.php`.

## Build Tool Stack

| Tool | Purpose |
| --- | --- |
| `scripts/build.mjs` | Build and watch script. Uses Node built-ins, the esbuild and Sass packages, and ImageMagick `mogrify` |
| esbuild | JS bundling, code splitting, and minification. CSS minification and vendor prefixes |
| Dart Sass | SCSS compilation |
| Prettier | JS + SCSS formatting |
| ESLint 10 | JS linting (flat config) |
| Stylelint 17 | SCSS linting |
| ImageMagick | Image optimization via `mogrify` |

For live reload, `pnpm run watch` writes `assets/reload.json` after each rebuild, and `wp-content/mu-plugins/live-reload.php` adds a script to the site at `http://localhost` that polls that file. A SCSS change swaps the theme stylesheets in place, and any other change reloads the page. The mu-plugin runs only when `WP_ENVIRONMENT_TYPE` is `local`, which `compose.yml` sets.

## CLI Tools (`digitalblake/light-cli:6.9.0`)

PHP 8.4 / Node 26 / pnpm 12 / WP-CLI 3.0 / Composer 2 / ImageMagick 7 / zsh

Shell aliases inside container: `theme` (cd to theme root), `theme_components` (cd to theme_components/).

## Build Commands

All build commands run inside the `cli_tools` container from the theme root (`theme` alias to cd there).

| Command | Purpose |
| --- | --- |
| `pnpm run build` | Full build (minified JS and CSS, optimized images, static assets, no source maps) |
| `pnpm run build:prod` | Full build, then copy only the files the theme needs in production to `../core-wp-build/` |
| `pnpm run watch` | Build with source maps, then rebuild and live reload on each change |
| `pnpm run watch:all` | Same as `watch`, plus phpcbf and phpcs on each saved PHP file |
| `pnpm run lint` | Run `styles:lint` and `scripts:lint` |
| `pnpm run styles:lint` | Format + lint SCSS with Prettier and Stylelint |
| `pnpm run scripts:lint` | Format + lint JS with Prettier and ESLint |
| `pnpm run phpcs` | Run phpcbf, then PHPCS, against theme PHP files |
| `pnpm run phpcs:fix` | Auto-fix PHPCS violations with phpcbf |
| `pnpm run clean` | Delete compiled assets/ directory |

## WordPress standards

- Prefer native WordPress APIs over custom solutions — hooks, REST API, block API, etc.
- Avoid jQuery; use vanilla JS or the block editor's React / `wp.*` packages instead.

## Security scanning

- Snyk runs in a container through the `snyk` shell function from `digitalblake-system-setup`. See MAINTENANCE.md §8 for the commands.
- Always run `snyk code test` for new or modified first-party code (PHP and JS).
- If issues are found, fix them using the Snyk results as context, then rescan.
- Repeat until no new issues remain.
- Run `snyk test` when adding or upgrading dependencies.

## Developer Notes

- When making commits, always check the README.md and CHANGELOG.md files at root of project for any needed updates.
- Always check for accessibility (WCAG 2.1 AA) when developing new features.
- Always check for security when developing new features.
- When creating new blocks check for the pattern used on previous blocks and follow those patterns.
- When making CSS/SCSS follow the BEM naming convention.
- Always be sure code passes linting tools. WPCS for PHP, stylelint and prettier for CSS/SCSS, ESLint & prettier for JavaScript.
- The theme location in the docker cli_tools container is here: /home/webdev/www/public_html/wp-content/themes/core-wp

## Common Troubleshooting

- **Port in use (80, 3306, 8000):** Stop the conflicting process or remap the port in `compose.yml`.
- **WordPress container restarting:** DB health check is still running — wait ~30 s or check `docker compose logs db`.
- **Changed `.env` credentials, DB won't connect:** `docker compose down && rm -rf data/mysql && docker compose up -d`
- **`pnpm: command not found`:** Build commands must run inside the `cli_tools` container.
- **Build fails with missing packages:** Run `pnpm install` from the theme directory first.
- **Hooks not running:** Run `git config core.hooksPath .githooks` once per clone.
- **PHPCS hook fails:** Run `composer install` from `wp-content/` first.
- **XDebug breakpoints not hit:** Confirm `XDEBUG_MODE=debug` is set in `.env`, the `wordpress` container was recreated after the change, and "Listen for XDebug" is active in VSCode before loading the page.
- **`wp` commands not found:** WP-CLI runs inside `cli_tools` — `docker compose exec cli_tools zsh`.
- **Site not loading after DB import:** Run `wp search-replace https://production.com http://localhost --precise --all-tables`.
- **VS Code Prettier fails with "Cannot find module" for an older Prettier version:** A `pnpm install` in `cli_tools` deleted the Prettier version that the VS Code extension host still has loaded. Run **Developer: Reload Window** in VS Code.
