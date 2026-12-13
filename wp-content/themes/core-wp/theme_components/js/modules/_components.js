/**
 * Each component loads only when its selector is on the page. esbuild splits every dynamic import() into its own
 * file in assets/js, so a new component needs no build config change.
 */

async function loadAccordion() {
	const { initAccordion } = await import('./_accordion.js')
	initAccordion()
}

if (document.querySelector('[data-accordion]')) {
	loadAccordion()
}

async function loadTabs() {
	const { initTabs } = await import('./_tabs.js')
	initTabs()
}

if (document.querySelector('[data-tabs]')) {
	loadTabs()
}

async function loadPrismCode() {
	const { initPrismCode } = await import('./_prism-code.js')
	initPrismCode()
}

if (document.querySelector('.wp-block-code, pre')) {
	loadPrismCode()
}
