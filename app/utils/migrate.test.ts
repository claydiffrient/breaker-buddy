import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, test } from 'vite-plus/test'
import { migrate } from '../../other/migrate.ts'

const migrationsDir = path.resolve('prisma/migrations')
let dir: string | undefined

afterEach(() => {
	if (dir) rmSync(dir, { recursive: true, force: true })
	dir = undefined
})

function tempDatabase() {
	dir = mkdtempSync(path.join(tmpdir(), 'migrate-test-'))
	return path.join(dir, 'nested', 'sqlite.db')
}

test('applies every migration once and records it like Prisma', () => {
	const databasePath = tempDatabase()
	const log = () => {}

	const applied = migrate({ databasePath, migrationsDir, log })
	expect(applied).toBeGreaterThan(0)
	expect(migrate({ databasePath, migrationsDir, log })).toBe(0)

	const db = new DatabaseSync(databasePath)
	const rows = db
		.prepare(
			'SELECT migration_name, checksum, finished_at, applied_steps_count FROM _prisma_migrations ORDER BY migration_name',
		)
		.all()
	expect(rows).toHaveLength(applied)
	for (const row of rows) {
		expect(row.checksum).toMatch(/^[0-9a-f]{64}$/)
		expect(row.finished_at).toEqual(expect.any(Number))
		expect(row.applied_steps_count).toBe(1)
	}
	const tables = db
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
		.all()
		.map((t) => t.name)
	expect(tables).toEqual(expect.arrayContaining(['User', 'Panel', 'Breaker']))
	expect(db.prepare('PRAGMA journal_mode').get()).toEqual({
		journal_mode: 'wal',
	})
	db.close()
})

test('refuses to continue after a failed migration', () => {
	const databasePath = tempDatabase()
	migrate({ databasePath, migrationsDir, log: () => {} })
	const db = new DatabaseSync(databasePath)
	db.prepare(
		"INSERT INTO _prisma_migrations (id, checksum, migration_name, started_at) VALUES ('x', 'y', '99999999999999_broken', 0)",
	).run()
	db.close()

	expect(() => migrate({ databasePath, migrationsDir, log: () => {} })).toThrow(
		/99999999999999_broken failed earlier/,
	)
})
