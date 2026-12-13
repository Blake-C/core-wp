import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, watch, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import * as esbuild from 'esbuild'
import * as sass from 'sass'

const run = promisify(execFile)

const THEME_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE_DIR = join(THEME_DIR, 'theme_components')
const ASSETS_DIR = join(THEME_DIR, 'assets')
const CSS_DIR = join(ASSETS_DIR, 'css')
const JS_DIR = join(ASSETS_DIR, 'js')
const IMAGES_DIR = join(ASSETS_DIR, 'images')

// wp-content/mu-plugins/live-reload.php polls this file. nginx denies dotfiles, so the name has no leading dot.
const RELOAD_FILE = join(ASSETS_DIR, 'reload.json')

// esbuild adds CSS vendor prefixes and lowers JS syntax for these browser versions.
const BROWSER_TARGETS = ['chrome120', 'edge120', 'firefox121', 'safari17']

// Each entry becomes assets/js/bundle.<name>.js. Every dynamic import() becomes its own file next to it.
const JS_ENTRY_POINTS = [join(SOURCE_DIR, 'js/global-scripts.js')]

const OPTIMIZED_IMAGE = /\.(png|jpe?g)$/i
const IMAGE_MAX_SIZE = '1500x1500>'
const IMAGE_QUALITY = '70'
const IMAGE_JOBS = 4
const WATCH_DEBOUNCE_MS = 150

const STATIC_DIRS = ['fonts', 'icons']
const RELOAD_DIRS = ['inc', 'parts', 'patterns', 'templates']
const PHPCS_ARGS = ['--standard=phpcs.xml', '--basepath=./']

const args = new Set(process.argv.slice(2))
const isWatch = args.has('--watch')
const runPhpcsOnSave = args.has('--phpcs')

async function buildStyles() {
	mkdirSync(CSS_DIR, { recursive: true })

	const entries = readdirSync(join(SOURCE_DIR, 'sass')).filter(
		file => file.endsWith('.scss') && !file.startsWith('_')
	)

	await Promise.all(
		entries.map(async file => {
			const name = basename(file, '.scss')
			const result = sass.compile(join(SOURCE_DIR, 'sass', file), {
				loadPaths: [join(THEME_DIR, 'node_modules')],
				sourceMap: isWatch,
				sourceMapIncludeSources: isWatch,
			})

			let css = result.css
			if (result.sourceMap) {
				result.sourceMap.sources = result.sourceMap.sources.map(source =>
					relative(CSS_DIR, fileURLToPath(source))
				)
				const map = Buffer.from(JSON.stringify(result.sourceMap)).toString('base64')
				css += `\n/*# sourceMappingURL=data:application/json;base64,${map} */`
			}

			const output = await esbuild.transform(css, {
				loader: 'css',
				minify: true,
				sourcemap: isWatch ? 'inline' : false,
				target: BROWSER_TARGETS,
			})
			writeFileSync(join(CSS_DIR, `${name}.min.css`), output.code)
		})
	)
}

async function buildScripts() {
	rmSync(JS_DIR, { recursive: true, force: true })

	await esbuild.build({
		entryPoints: JS_ENTRY_POINTS,
		outdir: JS_DIR,
		entryNames: 'bundle.[name]',
		chunkNames: 'chunk.[name]-[hash]',
		bundle: true,
		splitting: true,
		format: 'esm',
		minify: !isWatch,
		sourcemap: isWatch ? 'linked' : false,
		target: BROWSER_TARGETS,
		logLevel: 'warning',
	})
}

function copyStatic() {
	for (const dir of STATIC_DIRS) {
		cpSync(join(SOURCE_DIR, dir), join(ASSETS_DIR, dir), { recursive: true })
	}
}

async function buildImages() {
	rmSync(IMAGES_DIR, { recursive: true, force: true })
	cpSync(join(SOURCE_DIR, 'images'), IMAGES_DIR, { recursive: true })

	const files = readdirSync(IMAGES_DIR, { recursive: true })
		.filter(file => OPTIMIZED_IMAGE.test(file))
		.map(file => join(IMAGES_DIR, file))

	try {
		for (let i = 0; i < files.length; i += IMAGE_JOBS) {
			await Promise.all(
				files
					.slice(i, i + IMAGE_JOBS)
					.map(file => run('mogrify', ['-strip', '-resize', IMAGE_MAX_SIZE, '-quality', IMAGE_QUALITY, file]))
			)
		}
	} catch (error) {
		if (error.code !== 'ENOENT') throw error
		console.warn('ImageMagick (mogrify) not found. Images were copied without optimization.')
	}
}

async function phpcs(file) {
	const target = relative(THEME_DIR, file)
	const phpcsBin = tool => [`../../vendor/bin/${tool}`, ...PHPCS_ARGS, target]

	// phpcbf exits non-zero after it fixes a file, so its exit code does not show whether any errors remain.
	await run('php', phpcsBin('phpcbf'), { cwd: THEME_DIR }).catch(() => {})
	try {
		await run('php', phpcsBin('phpcs'), { cwd: THEME_DIR })
	} catch (error) {
		console.log(error.stdout || error.message)
	}
}

function signalReload(type) {
	writeFileSync(RELOAD_FILE, JSON.stringify({ time: Date.now(), type }))
}

function createTask(name, action, reloadType) {
	let timer = null
	let running = false
	let pending = false

	const start = async () => {
		if (running) {
			pending = true
			return
		}
		running = true
		const startedAt = Date.now()
		try {
			if (action) {
				await action()
				console.log(`${name} rebuilt in ${Date.now() - startedAt} ms`)
			}
			signalReload(reloadType)
		} catch (error) {
			console.error(`${name} failed:\n${error.message}`)
		}
		running = false
		if (pending) {
			pending = false
			start()
		}
	}

	return () => {
		clearTimeout(timer)
		timer = setTimeout(start, WATCH_DEBOUNCE_MS)
	}
}

function startWatching() {
	const staticTask = createTask('Static assets', copyStatic, 'full')
	const tasks = {
		sass: createTask('Styles', buildStyles, 'css'),
		js: createTask('Scripts', buildScripts, 'full'),
		images: createTask('Images', buildImages, 'full'),
		fonts: staticTask,
		icons: staticTask,
	}
	const reloadPage = createTask('Templates', null, 'full')

	watch(SOURCE_DIR, { recursive: true }, (event, file) => {
		const task = file && tasks[file.split('/')[0]]
		if (task) task()
	})

	const phpcsTimers = new Map()
	const phpcsRunning = new Set()

	const onTemplateChange = dir => (event, file) => {
		if (!file) return
		const path = join(THEME_DIR, dir, file)
		if (!runPhpcsOnSave || extname(file) !== '.php') {
			reloadPage()
			return
		}

		// phpcbf rewrites the file it fixes, which fires another event for the same file.
		if (phpcsRunning.has(path)) return

		// One save can fire several events for the same file, so phpcs waits until they stop.
		clearTimeout(phpcsTimers.get(path))
		phpcsTimers.set(
			path,
			setTimeout(async () => {
				phpcsTimers.delete(path)
				if (existsSync(path)) {
					phpcsRunning.add(path)
					try {
						await phpcs(path)
					} finally {
						phpcsRunning.delete(path)
					}
				}
				reloadPage()
			}, WATCH_DEBOUNCE_MS)
		)
	}

	for (const dir of RELOAD_DIRS) {
		watch(join(THEME_DIR, dir), { recursive: true }, onTemplateChange(dir))
	}
	watch(THEME_DIR, (event, file) => {
		if (file === 'theme.json' || extname(file || '') === '.php') onTemplateChange('.')(event, file)
	})

	const stop = () => {
		rmSync(RELOAD_FILE, { force: true })
		process.exit(0)
	}
	process.on('SIGINT', stop)
	process.on('SIGTERM', stop)

	signalReload('full')
	console.log('Watching theme_components, templates, parts, patterns, and inc. Press Ctrl+C to stop.')
}

const startedAt = Date.now()
rmSync(ASSETS_DIR, { recursive: true, force: true })
mkdirSync(ASSETS_DIR, { recursive: true })

try {
	await Promise.all([buildStyles(), buildScripts(), buildImages(), copyStatic()])
	console.log(`Build complete in ${Date.now() - startedAt} ms`)
} catch (error) {
	console.error(error.message)
	if (!isWatch) process.exit(1)
}

if (isWatch) startWatching()
