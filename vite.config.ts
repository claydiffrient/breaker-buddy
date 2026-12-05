import { reactRouter } from '@react-router/dev/vite'
import {
	type SentryReactRouterBuildOptions,
	sentryReactRouter,
} from '@sentry/react-router/vite'
import tailwindcss from '@tailwindcss/vite'
import { reactRouterDevTools } from 'react-router-devtools'
import { defineConfig, lazyPlugins } from 'vite-plus'
import { envOnlyMacros } from 'vite-env-only'
import { iconsSpritesheet } from 'vite-plugin-icons-spritesheet'

const MODE = process.env.NODE_ENV

export default defineConfig((config) => ({
	lint: {
		plugins: ['oxc', 'typescript', 'unicorn', 'import'],
		jsPlugins: [
			{
				name: 'vite-plus',
				specifier: 'vite-plus/oxlint-plugin',
			},
		],
		categories: {
			correctness: 'warn',
		},
		// Type errors are reported here too, so run React Router's typegen
		// first (`npm run typecheck` does).
		options: {
			typeAware: true,
			typeCheck: true,
		},
		env: {
			builtin: true,
			browser: true,
			node: true,
		},
		ignorePatterns: [
			'**/.cache/**',
			'**/node_modules/**',
			'**/build/**',
			'**/public/**',
			'**/*.json',
			'**/playwright-report/**',
			'**/server-build/**',
			'**/dist/**',
			'**/coverage/**',
			'**/*.tsbuildinfo',
			'**/.react-router/**',
			'**/.wrangler/**',
			'**/worker-configuration.d.ts',
			'app/generated/**',
		],
		rules: {
			'no-unexpected-multiline': 'error',
			'no-warning-comments': [
				'error',
				{
					terms: ['FIXME'],
					location: 'anywhere',
				},
			],
			'import/no-duplicates': [
				'warn',
				{
					preferInline: true,
				},
			],
			'vite-plus/prefer-vite-plus-imports': 'error',
		},
		overrides: [
			{
				files: ['**/*.tsx', '**/*.jsx'],
				rules: {
					'react/jsx-key': 'warn',
				},
				plugins: ['react'],
			},
			{
				files: ['**/*.ts?(x)', '**/*.js?(x)'],
				rules: {
					'react/rules-of-hooks': 'error',
					'react/exhaustive-deps': 'warn',
				},
				plugins: ['react'],
			},
			{
				files: ['**/*.js?(x)'],
				rules: {
					'no-undef': 'error',
					'no-unused-vars': [
						'warn',
						{
							args: 'after-used',
							argsIgnorePattern: '^(_|ignored)',
							ignoreRestSiblings: true,
							varsIgnorePattern: '^(_|ignored)',
						},
					],
				},
			},
			{
				files: ['**/*.ts?(x)'],
				rules: {
					'import/consistent-type-specifier-style': ['warn', 'prefer-inline'],
					'no-unused-vars': [
						'warn',
						{
							args: 'after-used',
							argsIgnorePattern: '^(_|ignored)',
							ignoreRestSiblings: true,
							varsIgnorePattern: '^(_|ignored)',
						},
					],
					'typescript/consistent-type-imports': [
						'warn',
						{
							prefer: 'type-imports',
							disallowTypeAnnotations: true,
							fixStyle: 'inline-type-imports',
						},
					],
					'typescript/no-misused-promises': [
						'error',
						{
							checksVoidReturn: false,
						},
					],
					'typescript/no-floating-promises': 'error',
				},
			},
			{
				files: ['**/*.ts?(x)', '**/*.js?(x)'],
				rules: {
					'no-restricted-imports': [
						'error',
						{
							patterns: [
								{
									group: [
										'**/tests/**',
										'**/#tests/**',
										'**/__tests__/**/*',
										'**/*.test.*',
										'**/*.spec.*',
									],
									message: 'Do not import test files in source files',
								},
							],
						},
					],
				},
			},
			{
				files: [
					'**/tests/**',
					'**/#tests/**',
					'**/__tests__/**/*',
					'**/*.test.*',
					'**/*.spec.*',
				],
				rules: {
					// Playwright fixtures are destructured from the test context, which
					// this rule misreads as detached methods.
					'typescript/unbound-method': 'off',
					'vitest/no-focused-tests': 'warn',
					'vitest/no-import-node-test': 'error',
					'vitest/prefer-comparison-matcher': 'error',
					'vitest/prefer-equality-matcher': 'error',
					'vitest/prefer-to-be': 'error',
					'vitest/prefer-to-contain': 'error',
					'vitest/prefer-to-have-length': 'error',
					'vitest/valid-expect-in-promise': 'error',
					'vitest/valid-expect': 'error',
				},
				plugins: ['vitest'],
			},
			{
				files: ['**/tests/**/*.ts'],
				rules: {
					'react/rules-of-hooks': 'off',
				},
				plugins: ['react'],
			},
		],
	},
	fmt: {
		arrowParens: 'always',
		bracketSameLine: false,
		bracketSpacing: true,
		embeddedLanguageFormatting: 'auto',
		endOfLine: 'lf',
		htmlWhitespaceSensitivity: 'css',
		jsxSingleQuote: false,
		printWidth: 80,
		proseWrap: 'always',
		quoteProps: 'as-needed',
		semi: false,
		singleAttributePerLine: false,
		singleQuote: true,
		tabWidth: 2,
		trailingComma: 'all',
		useTabs: true,
		sortPackageJson: false,
		sortTailwindcss: {
			functions: ['clsx', 'cn', 'cva'],
			attributes: ['class', 'className', 'ngClass', '.*[cC]lassName'],
		},
		overrides: [
			{
				files: ['**/package.json'],
				options: {
					useTabs: false,
				},
			},
			{
				files: ['**/*.mdx'],
				options: {
					proseWrap: 'preserve',
					htmlWhitespaceSensitivity: 'ignore',
				},
			},
		],
		ignorePatterns: [
			'node_modules',
			'/build',
			'/public/build',
			'/server-build',
			'.env',
			'/test-results/',
			'/playwright-report/',
			'/playwright/.cache/',
			'/tests/fixtures/email/*.json',
			'/coverage',
			'/prisma/migrations',
			'package-lock.json',
		],
	},
	build: {
		target: 'es2022',
		cssMinify: MODE === 'production',

		rollupOptions: {
			external: [/node:.*/, 'fsevents'],
		},

		assetsInlineLimit: (source: string) => {
			if (
				source.endsWith('favicon.svg') ||
				source.endsWith('apple-touch-icon.png')
			) {
				return false
			}
		},

		sourcemap: true,
	},
	server: {
		watch: {
			ignored: ['**/playwright-report/**'],
		},
	},
	sentryConfig,
	plugins: lazyPlugins(() => [
		envOnlyMacros(),
		tailwindcss(),
		reactRouterDevTools(),

		iconsSpritesheet({
			inputDir: './other/svg-icons',
			outputDir: './app/components/ui/icons',
			fileName: 'sprite.svg',
			withTypes: true,
			iconNameTransformer: (name) => name,
		}),
		// it would be really nice to have this enabled in tests, but we'll have to
		// wait until https://github.com/remix-run/remix/issues/9871 is fixed
		MODE === 'test' ? null : reactRouter(),
		// Vitest runs jsdom tests in Vite's client environment, but those tests
		// still import server modules. Vite refuses to resolve `node:sqlite`
		// there (used by cache.server.ts), so leave it to Node in tests.
		MODE === 'test'
			? {
					name: 'test-externalize-node-sqlite',
					enforce: 'pre' as const,
					resolveId(id: string) {
						if (id === 'node:sqlite') return { id, external: true }
					},
				}
			: null,
		MODE === 'production' && process.env.SENTRY_AUTH_TOKEN
			? sentryReactRouter(sentryConfig, config)
			: null,
	]),
	test: {
		include: ['./app/**/*.test.{ts,tsx}', './other/**/*.test.ts'],
		setupFiles: ['./tests/setup/setup-test-env.ts'],
		globalSetup: ['./tests/setup/global-setup.ts'],
		restoreMocks: true,
		coverage: {
			include: ['app/**/*.{ts,tsx}'],
			all: true,
		},
	},
}))

const sentryConfig: SentryReactRouterBuildOptions = {
	authToken: process.env.SENTRY_AUTH_TOKEN,
	org: process.env.SENTRY_ORG,
	project: process.env.SENTRY_PROJECT,

	release: {
		name: process.env.COMMIT_SHA,
		setCommits: {
			auto: true,
		},
	},
	sourcemaps: {
		filesToDeleteAfterUpload: ['./build/**/*.map', '.server-build/**/*.map'],
	},
}
