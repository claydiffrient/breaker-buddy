import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, test } from 'vite-plus/test'
import { prisma } from '#app/utils/db.server.ts'
import { createUser } from '#tests/db-utils.ts'
import { importBreakersLocal } from './breakers-local-import.ts'

// breakers.local's schema as of its last migration
// (20250907025342_add_tandem_breaker_support)
const SOURCE_SCHEMA = `
CREATE TABLE "panels" (
	"id" TEXT NOT NULL PRIMARY KEY,
	"name" TEXT NOT NULL,
	"location" TEXT NOT NULL,
	"createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	"updatedAt" DATETIME NOT NULL
);
CREATE TABLE "circuit_breakers" (
	"id" TEXT NOT NULL PRIMARY KEY,
	"position" INTEGER NOT NULL,
	"positionEnd" INTEGER,
	"amperage" INTEGER NOT NULL,
	"poles" INTEGER NOT NULL DEFAULT 1,
	"type" TEXT NOT NULL DEFAULT 'SINGLE_POLE',
	"subPosition" TEXT,
	"label" TEXT,
	"createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	"updatedAt" DATETIME NOT NULL,
	"panelId" TEXT NOT NULL,
	"subpanelId" TEXT
);
CREATE TABLE "fixtures" (
	"id" TEXT NOT NULL PRIMARY KEY,
	"name" TEXT NOT NULL,
	"createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	"updatedAt" DATETIME NOT NULL,
	"breakerId" TEXT NOT NULL
);
`

// Prisma 6 stored DateTime as epoch milliseconds
const T = 1757212345678

let dir: string
let sourcePath: string
let targetPath: string

beforeEach(() => {
	dir = mkdtempSync(path.join(tmpdir(), 'breakers-local-'))
	sourcePath = path.join(dir, 'database.db')
	targetPath = process.env.DATABASE_URL!.replace(/^file:/, '')

	const source = new DatabaseSync(sourcePath)
	source.exec(SOURCE_SCHEMA)
	const panel = source.prepare('INSERT INTO panels VALUES (?, ?, ?, ?, ?)')
	panel.run('pmain', 'Main Panel', 'Basement', T, T)
	panel.run('pgarage', 'Garage', 'Detached garage', T, T)
	const breaker = source.prepare(
		`INSERT INTO circuit_breakers
			(id, position, positionEnd, amperage, poles, type, subPosition, label, createdAt, updatedAt, panelId, subpanelId)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
	)
	breaker.run(
		'b1',
		1,
		null,
		20,
		1,
		'SINGLE_POLE',
		null,
		'Kitchen',
		T,
		T,
		'pmain',
		null,
	)
	breaker.run(
		'b2',
		2,
		3,
		30,
		2,
		'DOUBLE_POLE',
		null,
		'Dryer',
		T,
		T,
		'pmain',
		null,
	)
	breaker.run(
		'b5a',
		5,
		null,
		15,
		1,
		'TANDEM_HORIZONTAL',
		'A',
		null,
		T,
		T,
		'pmain',
		null,
	)
	breaker.run(
		'b5b',
		5,
		null,
		15,
		1,
		'TANDEM_HORIZONTAL',
		'B',
		null,
		T,
		T,
		'pmain',
		null,
	)
	breaker.run(
		'b7a',
		7,
		null,
		20,
		1,
		'TANDEM_VERTICAL',
		'A',
		'Bath',
		T,
		T,
		'pmain',
		null,
	)
	breaker.run(
		'b7b',
		7,
		null,
		20,
		1,
		'TANDEM_VERTICAL',
		'B',
		null,
		T,
		T,
		'pmain',
		null,
	)
	breaker.run(
		'b25',
		25,
		26,
		60,
		2,
		'SUBPANEL_FEEDER',
		null,
		'Garage',
		T,
		T,
		'pmain',
		'pgarage',
	)
	source
		.prepare('INSERT INTO fixtures VALUES (?, ?, ?, ?, ?)')
		.run('f1', 'Porch light', T, T, 'b1')
	source.close()
})

afterEach(() => {
	rmSync(dir, { recursive: true, force: true })
})

test('imports every breaker type, a fixture and a feeder, once', async () => {
	const user = await prisma.user.create({
		data: createUser(),
		select: { id: true, username: true },
	})
	const options = { sourcePath, targetPath, username: user.username }

	const dryRun = importBreakersLocal({ ...options, write: false })
	expect(dryRun.errors).toEqual([])
	expect(dryRun.written).toBe(false)
	expect(dryRun.created).toEqual({
		panels: 2,
		breakers: 7,
		fixtures: 1,
		links: 1,
	})
	expect(await prisma.panel.count({ where: { ownerId: user.id } })).toBe(0)

	const run = importBreakersLocal({ ...options, write: true })
	expect(run.errors).toEqual([])
	expect(run.written).toBe(true)

	const panels = await prisma.panel.findMany({
		where: { ownerId: user.id },
		orderBy: { label: 'asc' },
		include: {
			breakers: {
				orderBy: [{ position: 'asc' }, { subPosition: 'asc' }],
				include: { fixtures: true },
			},
			fedBy: { select: { id: true } },
		},
	})
	expect(
		panels.map((p) => [p.id, p.label, p.location, p.breakerCount]),
	).toEqual([
		['pgarage', 'Garage', 'Detached garage', 20],
		// Highest used slot is 26, so the next allowed size up
		['pmain', 'Main Panel', 'Basement', 30],
	])
	const [garage, main] = panels
	expect(garage!.fedBy?.id).toBe('b25')
	expect(main!.createdAt.getTime()).toBe(T)
	expect(
		main!.breakers.map((b) => [
			b.id,
			b.type,
			b.position,
			b.positionEnd,
			b.poles,
			b.subPosition,
			b.subpanelId,
			b.isOccupied,
		]),
	).toEqual([
		['b1', 'SINGLE_POLE', 1, null, 1, '', null, true],
		['b2', 'DOUBLE_POLE', 2, 3, 2, '', null, true],
		['b5a', 'TANDEM_HORIZONTAL', 5, null, 1, 'A', null, true],
		['b5b', 'TANDEM_HORIZONTAL', 5, null, 1, 'B', null, true],
		['b7a', 'TANDEM_VERTICAL', 7, null, 1, 'A', null, true],
		['b7b', 'TANDEM_VERTICAL', 7, null, 1, 'B', null, true],
		['b25', 'SUBPANEL_FEEDER', 25, 26, 2, '', 'pgarage', true],
	])
	expect(main!.breakers[0]!.fixtures.map((f) => [f.id, f.name])).toEqual([
		['f1', 'Porch light'],
	])

	const again = importBreakersLocal({ ...options, write: true })
	expect(again.errors).toEqual([])
	expect(again.created).toEqual({
		panels: 0,
		breakers: 0,
		fixtures: 0,
		links: 0,
	})
	expect(again.skipped).toEqual({ panels: 2, breakers: 7, fixtures: 1 })
	expect(
		await prisma.breaker.count({ where: { panel: { ownerId: user.id } } }),
	).toBe(7)
})
