import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execa } from 'execa'
import { expect, test } from 'vite-plus/test'
import { migrate } from './migrate.ts'

test('a database it migrates is one Prisma considers up to date', async () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-'))
	const databasePath = path.join(dir, 'sqlite.db')
	const migrationsDir = path.join(process.cwd(), 'prisma/migrations')

	expect(migrate(databasePath, migrationsDir)).not.toHaveLength(0)
	expect(migrate(databasePath, migrationsDir)).toHaveLength(0)

	const status = await execa('npx', ['prisma', 'migrate', 'status'], {
		env: { DATABASE_URL: `file:${databasePath}` },
		reject: false,
	})
	expect(status.stdout).toContain('Database schema is up to date')
	fs.rmSync(dir, { recursive: true, force: true })
})
