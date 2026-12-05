// Applies prisma/migrations/* to the SQLite database at DATABASE_PATH and
// records them in _prisma_migrations exactly as `prisma migrate deploy` does,
// so the production image doesn't need the Prisma CLI (~190 MB). The Prisma
// CLI keeps working against the same database (migrate dev, migrate status).
//
// Usage: node other/migrate.ts [migrationsDir]  (Node runs it with type stripping)
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

type MigrationRow = {
	migration_name: string
	checksum: string
	finished_at: number | null
	rolled_back_at: number | null
}

export function migrate({
	databasePath,
	migrationsDir,
	log = console.log,
}: {
	databasePath: string
	migrationsDir: string
	log?: (message: string) => void
}) {
	mkdirSync(path.dirname(databasePath), { recursive: true })
	const db = new DatabaseSync(databasePath)
	try {
		// WAL mode reduces lock contention between requests (it persists in
		// the database file)
		db.exec('PRAGMA journal_mode = WAL;')
		// The same table Prisma's schema engine creates for SQLite
		db.exec(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id"                    TEXT PRIMARY KEY NOT NULL,
    "checksum"              TEXT NOT NULL,
    "finished_at"           DATETIME,
    "migration_name"        TEXT NOT NULL,
    "logs"                  TEXT,
    "rolled_back_at"        DATETIME,
    "started_at"            DATETIME NOT NULL DEFAULT current_timestamp,
    "applied_steps_count"   INTEGER UNSIGNED NOT NULL DEFAULT 0
)`)

		const rows = db
			.prepare(
				'SELECT migration_name, checksum, finished_at, rolled_back_at FROM _prisma_migrations',
			)
			.all() as Array<MigrationRow>
		const failed = rows.find((r) => !r.finished_at && !r.rolled_back_at)
		if (failed) {
			throw new Error(
				`Migration ${failed.migration_name} failed earlier. Fix the database, then mark it with \`prisma migrate resolve\`.`,
			)
		}
		const applied = new Map(
			rows.filter((r) => r.finished_at).map((r) => [r.migration_name, r]),
		)

		const names = readdirSync(migrationsDir, { withFileTypes: true })
			.filter(
				(d) =>
					d.isDirectory() &&
					existsSync(path.join(migrationsDir, d.name, 'migration.sql')),
			)
			.map((d) => d.name)
			.sort()

		let count = 0
		for (const name of names) {
			const sql = readFileSync(
				path.join(migrationsDir, name, 'migration.sql'),
				'utf8',
			)
			const checksum = createHash('sha256').update(sql).digest('hex')
			const existing = applied.get(name)
			if (existing) {
				if (existing.checksum !== checksum) {
					log(`⚠️ Migration ${name} was modified after it was applied.`)
				}
				continue
			}

			const id = randomUUID()
			db.prepare(
				'INSERT INTO _prisma_migrations (id, checksum, migration_name, started_at, applied_steps_count) VALUES (?, ?, ?, ?, 0)',
			).run(id, checksum, name, Date.now())
			try {
				db.exec(sql)
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error)
				db.prepare('UPDATE _prisma_migrations SET logs = ? WHERE id = ?').run(
					error instanceof Error ? (error.stack ?? message) : message,
					id,
				)
				throw new Error(`Migration ${name} failed: ${message}`, {
					cause: error,
				})
			}
			db.prepare(
				'UPDATE _prisma_migrations SET finished_at = ?, applied_steps_count = 1 WHERE id = ?',
			).run(Date.now(), id)
			log(`Applied migration ${name}`)
			count++
		}
		log(
			count
				? `Applied ${count} migration(s).`
				: 'Database is up to date, no migrations to apply.',
		)
		return count
	} finally {
		db.close()
	}
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const databasePath = process.env.DATABASE_PATH
	if (!databasePath) {
		console.error('DATABASE_PATH is not set')
		process.exit(1)
	}
	try {
		migrate({
			databasePath,
			migrationsDir: path.resolve(process.argv[2] ?? 'prisma/migrations'),
		})
	} catch (error) {
		console.error(
			`❌ ${error instanceof Error ? error.message : String(error)}`,
		)
		process.exit(1)
	}
}
