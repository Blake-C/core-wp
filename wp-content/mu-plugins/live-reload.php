<?php
/**
 * Plugin Name: Live Reload
 * Description: Swaps the theme stylesheets in place or reloads the page when `pnpm run watch` rebuilds the theme.
 *              Runs only when the environment type is "local" and the watcher is running.
 * Version: 1.0.0
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

add_action(
	'wp_enqueue_scripts',
	static function () {
		$reload_file = get_stylesheet_directory() . '/assets/reload.json';

		// The theme watcher writes reload.json when it starts and deletes it when it stops.
		if ( 'local' !== wp_get_environment_type() || ! file_exists( $reload_file ) ) {
			return;
		}

		$settings = array(
			'reloadUrl' => get_stylesheet_directory_uri() . '/assets/reload.json',
			'cssUrl'    => get_stylesheet_directory_uri() . '/assets/css/',
			'interval'  => 1000,
		);

		$script = <<<'JS'
(function (settings) {
	var lastTime = null;

	function swapStylesheets(version) {
		document.querySelectorAll('link[rel="stylesheet"]').forEach(function (link) {
			if (link.href.indexOf(settings.cssUrl) !== 0) return;
			var url = new URL(link.href);
			url.searchParams.set('ver', version);
			var next = link.cloneNode();
			next.href = url.toString();
			next.addEventListener('load', function () {
				link.remove();
			});
			link.after(next);
		});
	}

	function poll() {
		if (document.hidden) return;
		fetch(settings.reloadUrl, { cache: 'no-store' })
			.then(function (response) {
				return response.ok ? response.json() : null;
			})
			.then(function (data) {
				if (!data) return;
				if (lastTime !== null && data.time !== lastTime) {
					if (data.type === 'css') {
						swapStylesheets(data.time);
					} else {
						window.location.reload();
					}
				}
				lastTime = data.time;
			})
			.catch(function () {});
	}

	setInterval(poll, settings.interval);
	poll();
})
JS;

		wp_register_script( 'core-wp-live-reload', false, array(), '1.0.0', true );
		wp_enqueue_script( 'core-wp-live-reload' );
		wp_add_inline_script( 'core-wp-live-reload', $script . '(' . wp_json_encode( $settings ) . ');' );
	}
);
