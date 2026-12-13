# Core WP Developer Framework

WordPress starter framework for block theme development with a Docker-first local dev workflow. The Docker stack is for local development only, and this repo has no production compose file, image build, or deploy script.

---

## Quick Start

```bash
git clone https://github.com/Blake-C/core-wp.git your-project-name
cd your-project-name
rm -rf .git && git init && git add -A
git commit -m "Initial Commit"
git config core.hooksPath .githooks
docker compose up -d
docker compose exec cli_tools zsh
```

Inside the container:

```bash
wp-init
```

`wp-init` installs and builds the theme & composer packages, configures WordPress, sets the homepage and theme, and removes default themes and plugins.

---

## Access

| Resource | URL |
| --- | --- |
| Site | http://localhost |
| phpMyAdmin | http://localhost:8000 |

phpMyAdmin credentials: server `db`, user/password from `.env`.

---

## Build Commands

Run inside the `cli_tools` container (`docker compose exec cli_tools zsh`, then `theme` to cd to the theme):

| Command | Description |
| --- | --- |
| `pnpm run build` | Full build: minified styles and scripts, optimized images, static assets |
| `pnpm run build:prod` | Full build, then copy only the files the theme needs in production to `../core-wp-build/` |
| `pnpm run watch` | Rebuild on each change and live reload the site at http://localhost |
| `pnpm run watch:all` | Same as `watch`, plus phpcbf and phpcs on each saved PHP file |
| `pnpm run lint` | Format and lint SCSS and JS |

Live reload works through `wp-content/mu-plugins/live-reload.php`, which runs only when `WP_ENVIRONMENT_TYPE` is `local`, and `compose.yml` sets it to `local`.

---

## Importing an Existing Site

```bash
docker compose up -d
docker compose exec cli_tools zsh
```

1. Copy `plugins/` and `uploads/` into `wp-content/`
2. Import the database via phpMyAdmin at `http://localhost:8000`
3. Run a search-replace for the production URL:
   ```bash
   wp search-replace https://production.com http://localhost --precise --all-tables
   ```
4. Activate the theme and build:
   ```bash
   wp theme activate core-wp
   pnpm install && pnpm run build
   ```

---

## Maintenance & Updates

**[MAINTENANCE.md](MAINTENANCE.md)** is the step-by-step runbook for updating pnpm and Composer packages, the `light-cli` and `core-wp-wordpress` images, WordPress, and the base images, with the versioning and changelog conventions to follow.

---

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

> **Assisted by [Claude Code](https://claude.ai/claude-code)**
