# CLAUDE.md — core-wp Theme

## Theme type

WordPress **block theme** (Full Site Editing). There is no `header.php` or `footer.php`. Output that would traditionally go in those files is registered via `wp_head` / `wp_footer` hooks in `functions.php`. Example: favicon/icon meta tags are output by `core_wp_site_icons()` hooked to `wp_head` at priority 1.

## Build system

**Package manager:** pnpm (v12). Run all commands with `pnpm run`, never `npm run` (causes "Unknown env config store-dir" warning).

**Build commands run from inside the `cli_tools` Docker container**, so no package from `node_modules` runs on the host.

### Key scripts

| Script | What it does |
|---|---|
| `pnpm run build` | Full build with no source maps: clean, then styles, scripts, images, and static assets in parallel |
| `pnpm run build:prod` | Full build, then empty `../core-wp-build/` and copy the theme into it. It leaves out dotfiles, Markdown files, `node_modules`, `theme_components`, `scripts`, `phpcs`, `phpcs.xml`, `eslint.config.js`, `package.json`, the pnpm files, and the VS Code workspace file |
| `pnpm run watch` | Build with source maps, then rebuild the changed part and signal a live reload |
| `pnpm run watch:all` | Same as `watch`, plus phpcbf and phpcs on each saved PHP file |
| `pnpm run lint` | Prettier + Stylelint on SCSS, then Prettier + ESLint on JS |
| `pnpm run phpcs` | PHPCBF auto-fix then PHPCS lint |

`scripts/build.mjs` holds the whole pipeline. It uses Node built-ins, the esbuild and Sass packages, and ImageMagick `mogrify`:

- **Styles:** each `theme_components/sass/*.scss` file that does not start with `_` compiles with Sass, and esbuild minifies it and adds vendor prefixes for `BROWSER_TARGETS`. Output is `assets/css/<name>.min.css`.
- **Scripts:** esbuild bundles each entry in `JS_ENTRY_POINTS` to `assets/js/bundle.<name>.js` as an ES module. Every dynamic `import()` becomes its own `chunk.*.js` file. `functions.php` enqueues the bundle with `wp_enqueue_script_module()`, because a split ES module bundle has to load as `type="module"`.
- **Images:** copied to `assets/images`, then `mogrify` strips metadata from each PNG and JPEG file, caps it at 1500x1500, and sets quality 70.
- **Static assets:** `fonts/` and `icons/` are copied to `assets/`.

The build does not format or lint source files. `pnpm run lint` formats and lints the SCSS and JS, and the pre-commit hook lints staged files.

### Live reload

`pnpm run watch` uses `fs.watch` on `theme_components/`, `templates/`, `parts/`, `patterns/`, `inc/`, and the PHP files and `theme.json` in the theme root. After each rebuild it writes `assets/reload.json` with a timestamp and a type, `css` or `full`, and it deletes the file when it stops.

`wp-content/mu-plugins/live-reload.php` adds an inline script to front-end pages when `wp_get_environment_type()` is `local` and `assets/reload.json` exists. The script polls the file once a second. A `css` change swaps each stylesheet under `assets/css/` for a copy with a new `ver` query string, and a `full` change reloads the page. nginx denies dotfiles, so the file name has no leading dot.

## PHP / PHPCS

- Standards: WordPress Coding Standards + PHPCompatibility (via Composer at `../../vendor/`)
- Config: `phpcs.xml` — parallel=8, cache=`.phpcs.cache` (gitignored)
- Custom sniff: `phpcs/CoreWP/Sniffs/Debug/NoDebugFunctionsSniff.php`
  - Warns if `core_wp_print_pre()` or `core_wp_theme_error_log()` are called outside `utility-functions.php`
  - Both functions are gated by `WP_DEBUG` — they silently no-op in production
  - The `phpcs/` directory is excluded from linting (PHPCS PSR-4 naming conflicts with WordPress conventions)
- PHPCBF exits non-zero when it successfully fixes files, so the `phpcs` script joins the two commands with `;` and `scripts/build.mjs` ignores the phpcbf exit code
- Cache behavior: locally PHPCBF only re-scans changed files (fast); in Docker the cache doesn't persist so all 35 files are always scanned

## PHP coding conventions

- Build HTML as **PHP string concatenation**, not by switching in and out of PHP template tags. This applies especially in `functions.php` and `inc/` files.
- Always escape output at the point of use: `esc_url()` for URLs in `href`/`src`, `esc_attr()` for HTML attributes, `esc_html()` for text content.
- Use `esc_url()` (not `esc_html()`) for URL attributes.

## Theme file structure

```
functions.php          — Theme setup, enqueue scripts/styles, wp_head hooks
inc/
  includes.php         — Requires all files in inc/ subdirectories
  utility-functions.php — core_wp_cache_bust(), core_wp_print_pre(), core_wp_theme_error_log()
  components/          — Filters and small functional hooks
  custom-admin-functions/ — Login/admin page customizations
  shortcodes/          — [button], [div], [row], [column], [copyright]
  template-tags/       — Output helpers (posted-on, entry-footer, search meta description)
  classes/             — PHP classes (empty by default)
theme_components/      — Source files (edit these, not assets/)
  sass/                — SCSS source
  js/                  — JS source
  fonts/               — Font files (copied to assets/)
  icons/               — Favicon files (copied to assets/)
  images/              — Image source (optimized to assets/)
assets/                — Compiled output (gitignored, rebuilt on each build)
phpcs/                 — Custom PHPCS sniffs (excluded from linting)
scripts/               — build.mjs, the build and watch pipeline
parts/                 — Block template parts (FSE)
templates/             — Block templates (FSE)
patterns/              — Block patterns (content-* for post/page/search/none; hero/cta/feature-grid in Sections category)
```

## Accessibility

- Skip link (`<a class="skip-link screen-reader-text" href="#main-content">`) lives in `parts/header.html`
- All `<main>` landmarks have `id="main-content"` set via the `anchor` block attribute
- `inc/components/skip-link-tabindex.php` injects `tabindex="-1"` and class `skip-link-target` onto the main element via `render_block` filter, making it programmatically focusable
- `theme_components/js/modules/_skip-link.js` hides the skip link after it is activated
- Focus ring for the skip link target is defined in `partials/_generic-styles.scss` (`.skip-link-target:focus-visible`)

## Dependencies of note

- The theme runs on Node 26 (`engines` is `^26.15.0`), which `digitalblake/light-cli` 6.9.0 ships.
- `stylelint` 17 with `@wordpress/stylelint-config` 27 reports deprecated properties such as `word-wrap` and `clip` through the `property-no-deprecated` rule. stylelint stays on 17 because `@wordpress/stylelint-config` 27.3.0 requires `^17.14.1`.
- `pnpm-workspace.yaml` must contain only settings pnpm 12 recognizes. pnpm 12 fails the command on an unknown key because `packageManager` pins the running version.
- `allowBuilds` in `pnpm-workspace.yaml` sets `esbuild: false`. The esbuild postinstall script validates the platform binary, replaces the `bin/esbuild` shim with it, and downloads it if the platform package is missing. The JS API that `scripts/build.mjs` uses finds the binary at run time without the postinstall.
- The theme has no Babel or core-js. esbuild lowers syntax for `BROWSER_TARGETS` in `scripts/build.mjs` and adds no polyfills.

## Security scanning

- Snyk runs in a container through the `snyk` shell function from `digitalblake-system-setup`. See the root MAINTENANCE.md §8 for the commands.
- Always run `snyk code test` for new or modified first-party PHP and JS files.
- If issues are found, fix them using the Snyk results as context, then rescan.
- Repeat until no new issues remain.
- Run `snyk test` when adding or upgrading dependencies.

## Developer Notes

- When making commits, always check the README.md and CHANGELOG.md files at root of project for any needed updates.
- Always check for accessibility when developing new features.
- Always check for security when developing new features.
- When creating new blocks check for the pattern used on previous blocks and follow those patterns.
- When making CSS/SCSS follow the BEM naming convention.
- Always be sure code passes linting tools. WPCS for PHP, stylelint and prettier for CSS/SCSS, ESLint & prettier for JavaScript.
- The theme location in the docker cli_tools container is here: /home/webdev/www/public_html/wp-content/themes/core-wp