/**
 * Imports a breakers.local database into Breaker Buddy for one user.
 *
 *   docker compose exec breaker-buddy node server-build/import-breakers-local.js \
 *     --user <username> [--source /data/import-breakers-local.db] [--write]
 *
 * Dry run unless --write is given. Safe to run again: rows that already
 * exist are skipped. See docs/self-hosting.md.
 */
import path from 'node:path'
import { parseArgs } from 'node:util'
import { importBreakersLocal } from '../app/utils/breakers-local-import.ts'

const { values } = parseArgs({
	options: {
		user: { type: 'string' },
		source: { type: 'string' },
		target: { type: 'string' },
		write: { type: 'boolean', default: false },
		help: { type: 'boolean', default: false },
	},
})

const usage =
	'Usage: node server-build/import-breakers-local.js --user <username> [--source <file>] [--target <file>] [--write]'

if (values.help || !values.user) {
	console.log(usage)
	process.exit(values.help ? 0 : 1)
}

const dataDir = process.env.DATA_DIR ?? '/data'
const sourcePath =
	values.source ?? path.join(dataDir, 'import-breakers-local.db')
const targetPath = values.target ?? process.env.DATABASE_PATH
if (!targetPath) {
	console.error('Set DATABASE_PATH or pass --target')
	process.exit(1)
}

console.log(`Source: ${sourcePath}`)
console.log(`Target: ${targetPath}`)

try {
	const result = importBreakersLocal({
		sourcePath,
		targetPath,
		username: values.user,
		write: values.write,
	})
	for (const line of result.lines) console.log(line)
	for (const error of result.errors) console.error(`  x ${error}`)
	process.exit(result.errors.length > 0 ? 1 : 0)
} catch (error) {
	console.error(error instanceof Error ? error.message : error)
	process.exit(1)
}
