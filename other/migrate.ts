import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

type MigrationRow = {
	migration_name: string
	finished_at: number | null
	rolled_back_at: number | null
}

/**
 * Applies pending Prisma migrations to a SQLite database without the Prisma
 * CLI, recording each one in `_prisma_migrations` as `prisma migrate deploy`
 * does. Returns the names of the migrations it applied.
 */
export function migrate(databasePath: string, migrationsDir: string) {
	const db = new DatabaseSync(databasePath)
	try {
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
				'SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations',
			)
			.all() as Array<MigrationRow>
		const failed = rows.find(
			(row) => row.finished_at === null && row.rolled_back_at === null,
		)
		if (failed) {
			throw new Error(
				`Migration ${failed.migration_name} failed earlier. Fix the database, then mark it with \`prisma migrate resolve\`.`,
			)
		}
		const applied = new Set(
			rows
				.filter((row) => row.rolled_back_at === null)
				.map((row) => row.migration_name),
		)
		const pending = fs
			.readdirSync(migrationsDir, { withFileTypes: true })
			.filter((entry) => entry.isDirectory() && !applied.has(entry.name))
			.map((entry) => entry.name)
			.sort()

		for (const name of pending) {
			const sql = fs.readFileSync(
				path.join(migrationsDir, name, 'migration.sql'),
				'utf8',
			)
			const id = randomUUID()
			db.prepare(
				'INSERT INTO _prisma_migrations (id, checksum, migration_name, started_at) VALUES (?, ?, ?, ?)',
			).run(
				id,
				createHash('sha256').update(sql).digest('hex'),
				name,
				Date.now(),
			)
			try {
				db.exec(sql)
			} catch (error) {
				db.prepare('UPDATE _prisma_migrations SET logs = ? WHERE id = ?').run(
					String(error),
					id,
				)
				throw error
			}
			db.prepare(
				'UPDATE _prisma_migrations SET finished_at = ?, applied_steps_count = 1 WHERE id = ?',
			).run(Date.now(), id)
		}
		return pending
	} finally {
		db.close()
	}
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const databasePath = process.env.DATABASE_PATH
	if (!databasePath) throw new Error('DATABASE_PATH is not set')
	const applied = migrate(
		databasePath,
		path.join(
			path.dirname(fileURLToPath(import.meta.url)),
			'../prisma/migrations',
		),
	)
	console.log(
		applied.length
			? `Applied migrations: ${applied.join(', ')}`
			: 'No pending migrations',
	)
}
