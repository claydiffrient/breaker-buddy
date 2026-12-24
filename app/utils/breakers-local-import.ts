/**
 * One-off import of a breakers.local database (the retired Hono + Lit app)
 * into Breaker Buddy, for one user. Reads and writes SQLite directly with
 * node:sqlite so it runs in the production image without Prisma's CLI or any
 * other dependency. See other/import-breakers-local.ts for the command.
 */
import { DatabaseSync } from 'node:sqlite'
import {
	checkFeeder,
	checkFixtureBreaker,
	checkPlacement,
	isTandem,
	isTwoPole,
	type BreakerPlacement,
} from './breaker-rules.ts'
import { BREAKER_AMPERAGES } from './panel-validation.ts'

/** Common panel sizes, for guessing the size of an imported panel. */
const BREAKER_COUNTS = [2, 4, 6, 8, 10, 12, 16, 20, 24, 30, 32, 40, 42]

export const PANEL_DEFAULTS = {
	orientation: 'vertical',
	rows: 2,
	layout: 'Odd | Even',
	panelAmperage: 200,
	defaultBreakerSize: 20,
} as const
export const MIN_BREAKER_COUNT = 20

type Row = Record<string, string | number | bigint | null | Uint8Array>

/** A column value as text (SQLite columns here are TEXT or INTEGER). */
function text(value: Row[string] | undefined): string {
	if (value == null) return ''
	if (value instanceof Uint8Array) return new TextDecoder().decode(value)
	return String(value)
}

function textOrNull(value: Row[string] | undefined): string | null {
	return value == null ? null : text(value)
}

interface SourcePanel {
	id: string
	name: string
	location: string
	createdAt: string
	updatedAt: string
}

interface SourceBreaker extends BreakerPlacement {
	id: string
	panelId: string
	amperage: number
	poles: number
	label: string | null
	subpanelId: string | null
	createdAt: string
	updatedAt: string
}

interface SourceFixture {
	id: string
	name: string
	breakerId: string
	createdAt: string
	updatedAt: string
}

export interface ImportOptions {
	sourcePath: string
	targetPath: string
	username: string
	write: boolean
}

export interface ImportResult {
	/** Human-readable report, one line per entry */
	lines: string[]
	/** Problems that stopped the import; nothing was written when non-empty */
	errors: string[]
	created: { panels: number; breakers: number; fixtures: number; links: number }
	skipped: { panels: number; breakers: number; fixtures: number }
	written: boolean
}

/** Prisma's SQLite adapter stores DateTime as ISO text with an explicit offset. */
function toTimestamp(value: Row[string] | undefined) {
	const date =
		typeof value === 'number' || typeof value === 'bigint'
			? new Date(Number(value))
			: typeof value === 'string' && /^\d+$/.test(value)
				? new Date(Number(value))
				: new Date(text(value))
	if (Number.isNaN(date.getTime()))
		throw new Error(`Bad timestamp: ${text(value)}`)
	return date.toISOString().replace('Z', '+00:00')
}

function columnsOf(db: DatabaseSync, table: string) {
	const rows = db.prepare(`PRAGMA table_info("${table}")`).all() as Row[]
	return new Set(rows.map((row) => text(row.name)))
}

function readSource(db: DatabaseSync) {
	const tables = new Set(
		(
			db
				.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`)
				.all() as Row[]
		).map((row) => text(row.name)),
	)
	for (const table of ['panels', 'circuit_breakers', 'fixtures']) {
		if (!tables.has(table)) {
			throw new Error(
				`The source has no "${table}" table; is it a breakers.local database?`,
			)
		}
	}

	// Databases from before the tandem migration lack these columns
	const breakerColumns = columnsOf(db, 'circuit_breakers')
	const optional = (column: string, fallback: string) =>
		breakerColumns.has(column) ? `"${column}"` : `${fallback} AS "${column}"`

	const panels = (
		db
			.prepare(
				`SELECT id, name, location, createdAt, updatedAt FROM panels ORDER BY createdAt, id`,
			)
			.all() as Row[]
	).map((row): SourcePanel => ({
		id: text(row.id),
		name: text(row.name),
		location: text(row.location),
		createdAt: toTimestamp(row.createdAt),
		updatedAt: toTimestamp(row.updatedAt),
	}))

	const breakers = (
		db
			.prepare(
				`SELECT id, panelId, position, amperage, type, subpanelId, createdAt, updatedAt,
					${optional('positionEnd', 'NULL')}, ${optional('poles', 'NULL')},
					${optional('subPosition', 'NULL')}, ${optional('label', 'NULL')}
				FROM circuit_breakers ORDER BY panelId, position, subPosition`,
			)
			.all() as Row[]
	).map((row): SourceBreaker => ({
		id: text(row.id),
		panelId: text(row.panelId),
		position: Number(row.position),
		positionEnd: row.positionEnd == null ? null : Number(row.positionEnd),
		amperage: Number(row.amperage),
		poles: row.poles == null ? 0 : Number(row.poles),
		// The first breakers.local migration defaulted type to STANDARD
		type: row.type === 'STANDARD' ? 'SINGLE_POLE' : text(row.type),
		subPosition: text(row.subPosition),
		label: textOrNull(row.label),
		subpanelId: textOrNull(row.subpanelId),
		createdAt: toTimestamp(row.createdAt),
		updatedAt: toTimestamp(row.updatedAt),
	}))

	const fixtures = (
		db
			.prepare(
				`SELECT id, name, breakerId, createdAt, updatedAt FROM fixtures ORDER BY breakerId, name`,
			)
			.all() as Row[]
	).map((row): SourceFixture => ({
		id: text(row.id),
		name: text(row.name),
		breakerId: text(row.breakerId),
		createdAt: toTimestamp(row.createdAt),
		updatedAt: toTimestamp(row.updatedAt),
	}))

	return { panels, breakers, fixtures }
}

/** Smallest allowed slot count that covers every used slot, at least the minimum. */
export function deriveBreakerCount(highestSlot: number) {
	const needed = Math.max(highestSlot, MIN_BREAKER_COUNT)
	return BREAKER_COUNTS.find((count) => count >= needed) ?? null
}

function idSet(db: DatabaseSync, sql: string, ...params: string[]) {
	return new Set(
		(db.prepare(sql).all(...params) as Row[]).map((row) => text(row.id)),
	)
}

export function importBreakersLocal(options: ImportOptions): ImportResult {
	const lines: string[] = []
	const errors: string[] = []
	const created = { panels: 0, breakers: 0, fixtures: 0, links: 0 }
	const skipped = { panels: 0, breakers: 0, fixtures: 0 }
	const result = () => ({ lines, errors, created, skipped, written: false })
	let sectionStart = -1
	const endSection = () => {
		if (sectionStart >= 0 && lines.length === sectionStart)
			lines.push('  (none)')
	}
	const section = (title: string) => {
		endSection()
		lines.push('', title)
		sectionStart = lines.length
	}

	const sourceDb = new DatabaseSync(options.sourcePath, { readOnly: true })
	let source: ReturnType<typeof readSource>
	try {
		source = readSource(sourceDb)
	} finally {
		sourceDb.close()
	}

	const target = new DatabaseSync(options.targetPath)
	try {
		target.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')

		const user = target
			.prepare('SELECT id FROM User WHERE username = ?')
			.get(options.username) as Row | undefined
		if (!user) {
			errors.push(
				`No user named "${options.username}". Sign up in the app first.`,
			)
			return result()
		}
		const ownerId = String(user.id)

		lines.push(
			`Importing breakers.local data for "${options.username}" ${
				options.write ? '(writing)' : '(dry run: nothing will be written)'
			}`,
		)

		// What the target already has
		const targetPanels = new Map(
			(
				target
					.prepare('SELECT id, ownerId, label, breakerCount FROM Panel')
					.all() as Row[]
			).map((row) => [text(row.id), row]),
		)
		const existingBreakerIds = idSet(target, 'SELECT id FROM Breaker')
		const existingFixtureIds = idSet(target, 'SELECT id FROM Fixture')

		const panelName = new Map<string, string>()
		for (const [id, row] of targetPanels) panelName.set(id, text(row.label))
		for (const panel of source.panels) panelName.set(panel.id, panel.name)
		const breakerById = new Map(source.breakers.map((b) => [b.id, b]))
		const where = (b: SourceBreaker) =>
			`"${panelName.get(b.panelId) ?? b.panelId}" slot ${b.position}${b.subPosition}`

		// Panels
		section('Panels:')
		const breakerCounts = new Map<string, number>()
		const newPanels: Array<SourcePanel & { breakerCount: number }> = []
		for (const panel of source.panels) {
			const existing = targetPanels.get(panel.id)
			if (existing) {
				if (existing.ownerId !== ownerId) {
					errors.push(
						`Panel ${panel.id} ("${panel.name}") already belongs to another user`,
					)
					continue
				}
				breakerCounts.set(panel.id, Number(existing.breakerCount))
				skipped.panels++
				lines.push(`  = skip   "${panel.name}" (${panel.id}): already imported`)
				continue
			}
			const highestSlot = Math.max(
				0,
				...source.breakers
					.filter((b) => b.panelId === panel.id)
					.flatMap((b) => [b.position, b.positionEnd ?? 0]),
			)
			const breakerCount = deriveBreakerCount(highestSlot)
			if (breakerCount === null) {
				errors.push(
					`Panel "${panel.name}" uses slot ${highestSlot}, more than the 42 this import allows`,
				)
				continue
			}
			breakerCounts.set(panel.id, breakerCount)
			newPanels.push({ ...panel, breakerCount })
			created.panels++
			lines.push(
				`  + create "${panel.name}" (${panel.id})${panel.location ? `, ${panel.location}` : ''}`,
				`      defaults used: ${breakerCount} slots (${
					highestSlot
						? `highest used slot ${highestSlot}`
						: 'no breakers, so the minimum'
				}), ${PANEL_DEFAULTS.orientation}, ${
					PANEL_DEFAULTS.layout
				}, ${PANEL_DEFAULTS.panelAmperage} A panel, ${
					PANEL_DEFAULTS.defaultBreakerSize
				} A default breaker`,
			)
		}

		// Breakers
		section('Breakers:')
		const newBreakers: SourceBreaker[] = []
		for (const breaker of source.breakers) {
			if (existingBreakerIds.has(breaker.id)) {
				skipped.breakers++
				lines.push(
					`  = skip   ${where(breaker)} (${breaker.id}): already imported`,
				)
				continue
			}
			if (!breakerCounts.has(breaker.panelId)) {
				errors.push(`Breaker ${breaker.id} is in a panel that wasn't imported`)
				continue
			}
			const twoPole = isTwoPole(breaker.type)
			breaker.poles = twoPole ? 2 : 1
			if (twoPole && breaker.positionEnd == null) {
				// breakers.local always paired slot N with N + 1
				breaker.positionEnd = breaker.position + 1
				lines.push(
					`  ! ${where(breaker)} had no second slot; using ${breaker.positionEnd}`,
				)
			}
			if (!twoPole && breaker.positionEnd != null) {
				lines.push(
					`  ! ${where(breaker)} is ${breaker.type} but listed a second slot; dropping it`,
				)
				breaker.positionEnd = null
			}
			if (
				!(BREAKER_AMPERAGES as readonly number[]).includes(breaker.amperage)
			) {
				lines.push(
					`  ! ${where(breaker)}: ${breaker.amperage} A isn't in Breaker Buddy's list; kept as is, fix it in the app`,
				)
			}
			newBreakers.push(breaker)
			created.breakers++
			const slots = breaker.positionEnd
				? `slots ${breaker.position}-${breaker.positionEnd}`
				: `slot ${breaker.position}${breaker.subPosition}`
			lines.push(
				`  + create "${panelName.get(breaker.panelId)}" ${slots}, ${breaker.type}, ${breaker.amperage} A${
					breaker.label ? `, "${breaker.label}"` : ''
				}`,
			)
		}

		// Placement rules, against everything that will be in each panel
		const targetBreakers = (
			target
				.prepare(
					'SELECT id, panelId, type, position, positionEnd, subPosition FROM Breaker',
				)
				.all() as Row[]
		).map((row) => ({
			id: text(row.id),
			panelId: text(row.panelId),
			type: text(row.type),
			position: Number(row.position),
			positionEnd: row.positionEnd == null ? null : Number(row.positionEnd),
			subPosition: text(row.subPosition),
		}))
		for (const breaker of newBreakers) {
			const error = checkPlacement({
				breaker,
				others: [
					...targetBreakers.filter((b) => b.panelId === breaker.panelId),
					...newBreakers.filter((b) => b.panelId === breaker.panelId),
				],
				breakerCount: breakerCounts.get(breaker.panelId) ?? 0,
			})
			if (error) errors.push(`${where(breaker)}: ${error}`)
		}

		// Feeder links, checked once every panel is known
		section('Feeder links:')
		const ownedPanelIds = new Set([
			...[...targetPanels]
				.filter(([, row]) => row.ownerId === ownerId)
				.map(([id]) => id),
			...newPanels.map((panel) => panel.id),
		])
		const feeds = new Map<string, string>()
		const feederFor = new Map<string, string>()
		for (const row of target
			.prepare(
				'SELECT id, panelId, subpanelId FROM Breaker WHERE subpanelId IS NOT NULL',
			)
			.all() as Row[]) {
			feeds.set(text(row.subpanelId), text(row.panelId))
			feederFor.set(text(row.subpanelId), text(row.id))
		}
		const links: SourceBreaker[] = []
		for (const breaker of newBreakers) {
			const error = checkFeeder({
				type: breaker.type,
				panelId: breaker.panelId,
				subpanelId: breaker.subpanelId,
				ownedPanelIds,
				feeds,
				feederIdForSubpanel: breaker.subpanelId
					? feederFor.get(breaker.subpanelId)
					: null,
				breakerId: breaker.id,
			})
			if (error) {
				errors.push(`${where(breaker)}: ${error}`)
				continue
			}
			if (breaker.subpanelId) {
				feeds.set(breaker.subpanelId, breaker.panelId)
				feederFor.set(breaker.subpanelId, breaker.id)
				links.push(breaker)
				created.links++
				lines.push(
					`  + ${where(breaker)} feeds "${panelName.get(breaker.subpanelId)}"`,
				)
			}
		}

		// Fixtures
		section('Fixtures:')
		const newFixtures: SourceFixture[] = []
		for (const fixture of source.fixtures) {
			const breaker = breakerById.get(fixture.breakerId)
			const label = breaker ? where(breaker) : fixture.breakerId
			if (existingFixtureIds.has(fixture.id)) {
				skipped.fixtures++
				lines.push(`  = skip   "${fixture.name}" on ${label}: already imported`)
				continue
			}
			if (!breaker) {
				errors.push(
					`Fixture "${fixture.name}" is on a breaker that doesn't exist`,
				)
				continue
			}
			const error = checkFixtureBreaker(breaker.type)
			if (error) {
				errors.push(`Fixture "${fixture.name}" on ${label}: ${error}`)
				continue
			}
			newFixtures.push(fixture)
			created.fixtures++
			lines.push(`  + create "${fixture.name}" on ${label}`)
		}

		endSection()
		lines.push(
			'',
			`${options.write ? 'Creating' : 'Would create'} ${created.panels} panels, ${created.breakers} breakers (${created.links} feeder links), ${created.fixtures} fixtures; skipping ${skipped.panels} panels, ${skipped.breakers} breakers, ${skipped.fixtures} fixtures already there.`,
		)

		if (errors.length > 0) {
			lines.push('Nothing was written because of the errors below.')
			return result()
		}
		if (!options.write) {
			lines.push('Run again with --write to apply.')
			return result()
		}

		target.exec('BEGIN IMMEDIATE')
		try {
			const insertPanel = target.prepare(
				`INSERT INTO Panel (id, label, location, orientation, rows, breakerCount, layout,
					panelAmperage, defaultBreakerSize, createdAt, updatedAt, ownerId)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			for (const panel of newPanels) {
				insertPanel.run(
					panel.id,
					panel.name,
					panel.location,
					PANEL_DEFAULTS.orientation,
					PANEL_DEFAULTS.rows,
					panel.breakerCount,
					PANEL_DEFAULTS.layout,
					PANEL_DEFAULTS.panelAmperage,
					PANEL_DEFAULTS.defaultBreakerSize,
					panel.createdAt,
					panel.updatedAt,
					ownerId,
				)
			}
			const insertBreaker = target.prepare(
				`INSERT INTO Breaker (id, position, amperage, label, isOccupied, type, poles,
					positionEnd, subPosition, createdAt, updatedAt, panelId, subpanelId)
				VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, NULL)`,
			)
			for (const b of newBreakers) {
				insertBreaker.run(
					b.id,
					b.position,
					b.amperage,
					b.label,
					b.type,
					b.poles,
					b.positionEnd,
					isTandem(b.type) ? b.subPosition : '',
					b.createdAt,
					b.updatedAt,
					b.panelId,
				)
			}
			const insertFixture = target.prepare(
				`INSERT INTO Fixture (id, name, createdAt, updatedAt, breakerId) VALUES (?, ?, ?, ?, ?)`,
			)
			for (const f of newFixtures) {
				insertFixture.run(f.id, f.name, f.createdAt, f.updatedAt, f.breakerId)
			}
			// Linked last, once every panel exists
			const link = target.prepare(
				'UPDATE Breaker SET subpanelId = ? WHERE id = ?',
			)
			for (const b of links) link.run(b.subpanelId, b.id)
			target.exec('COMMIT')
		} catch (error) {
			target.exec('ROLLBACK')
			throw error
		}

		lines.push('Done.')
		return { ...result(), written: true }
	} finally {
		target.close()
	}
}
