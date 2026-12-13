import js from '@eslint/js'
import globals from 'globals'

export default [
	js.configs.recommended,
	{
		rules: {
			'no-console': 'warn',
		},
		languageOptions: {
			ecmaVersion: 2022,
			sourceType: 'module',
			globals: {
				...globals.browser,
			},
		},
	},
	{
		files: ['scripts/**/*.mjs'],
		rules: {
			'no-console': 'off',
		},
		languageOptions: {
			globals: {
				...globals.node,
			},
		},
	},
]
