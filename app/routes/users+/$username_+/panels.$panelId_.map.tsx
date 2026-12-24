import { useId, useRef, useState } from 'react'
import {
	data,
	Form,
	Link,
	redirect,
	useFetcher,
	useLocation,
	useNavigation,
} from 'react-router'
import { z } from 'zod'
import {
	DeleteFixtureDialog,
	FixtureFormDialog,
} from '#app/components/fixture-dialogs.tsx'
import { ErrorList, Field } from '#app/components/forms.tsx'
import { Button } from '#app/components/ui/button.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { Input } from '#app/components/ui/input.tsx'
import { StatusButton } from '#app/components/ui/status-button.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import { breakerSlotName } from '#app/utils/breaker-rules.ts'
import {
	groupByRoom,
	isMapped,
	mappingOrder,
	nextUnmapped,
} from '#app/utils/circuit-mapping.ts'
import { prisma } from '#app/utils/db.server.ts'
import { cn } from '#app/utils/misc.tsx'
import { findSlot, slotKey } from '#app/utils/panel-slots.ts'
import {
	BREAKER_LABEL_MAX,
	FIXTURE_NAME_MAX,
	type FormResult,
	ROOM_NAME_MAX,
	UnmappedFixtureActionSchema,
} from '#app/utils/panel-validation.ts'
import {
	createFixture,
	deleteFixture,
	failureData,
	mapBreaker,
	ownFixtures,
	updateFixture,
} from '#app/utils/panels.server.ts'
import { type Route } from './+types/panels.$panelId_.map.ts'

/**
 * Circuit mapping: switch a breaker off, tick what went dark, go to the next.
 * `?slot=5` is the step for that breaker; without it, the page shows how far
 * along the panel is and what is still to be found. `?last=3` names the
 * breaker just saved, to turn back on.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
	const userId = await requireUserId(request)
	const [panel, fixtures, rooms] = await Promise.all([
		prisma.panel.findFirst({
			where: { id: params.panelId, ownerId: userId },
			select: {
				id: true,
				label: true,
				layout: true,
				breakerCount: true,
				breakers: {
					select: {
						id: true,
						position: true,
						positionEnd: true,
						subPosition: true,
						type: true,
						amperage: true,
						label: true,
						mappedAt: true,
						fixtures: {
							orderBy: { name: 'asc' },
							select: { id: true, name: true },
						},
						subpanel: { select: { id: true, label: true } },
					},
				},
			},
		}),
		// From every panel, since a fixture can turn out to be on the wrong one
		prisma.fixture.findMany({
			where: ownFixtures(userId),
			orderBy: { name: 'asc' },
			select: {
				id: true,
				name: true,
				watts: true,
				room: { select: { name: true } },
				breaker: {
					select: {
						id: true,
						position: true,
						positionEnd: true,
						subPosition: true,
						panel: { select: { id: true, label: true } },
					},
				},
			},
		}),
		prisma.room.findMany({
			where: { ownerId: userId },
			orderBy: { name: 'asc' },
			select: { name: true },
		}),
	])
	if (!panel) throw new Response('Panel not found', { status: 404 })
	return data({
		panel,
		fixtures,
		roomNames: rooms.map((room) => room.name),
		username: params.username,
	})
}

export async function action({ request, params }: Route.ActionArgs) {
	const userId = await requireUserId(request)
	const formData = await request.formData()

	if (formData.get('intent') === 'map-breaker') {
		const breakerId = z.string().catch('').parse(formData.get('breakerId'))
		const newRooms = formData.getAll('newRoom')
		const result = await mapBreaker(userId, {
			panelId: params.panelId,
			breakerId,
			label: formData.get('label') ?? undefined,
			fixtureIds: formData.getAll('fixtureIds'),
			previousFixtureIds: formData.getAll('previousFixtureIds'),
			newFixtures: formData
				.getAll('newName')
				.map((name, i) => ({ name, room: newRooms[i] })),
		})
		if (!result.ok) return failureData(result)

		const panel = await prisma.panel.findFirstOrThrow({
			where: { id: params.panelId, ownerId: userId },
			select: {
				layout: true,
				breakers: {
					select: {
						id: true,
						position: true,
						subPosition: true,
						type: true,
						mappedAt: true,
						fixtures: { select: { id: true } },
					},
				},
			},
		})
		const order = mappingOrder(panel.breakers, panel.layout)
		const saved = order.find((breaker) => breaker.id === breakerId)
		const next = nextUnmapped(order, breakerId)
		const search = new URLSearchParams()
		if (next) search.set('slot', slotKey(next))
		if (saved) search.set('last', slotKey(saved))
		return redirect(
			`/users/${params.username}/panels/${params.panelId}/map?${search}`,
		)
	}

	const submission = UnmappedFixtureActionSchema.safeParse(
		Object.fromEntries(formData),
	)
	if (!submission.success) {
		const { fieldErrors, formErrors } = z.flattenError(submission.error)
		return data(
			{ status: 'error', fieldErrors, formErrors } satisfies FormResult,
			{ status: 400 },
		)
	}
	const input = submission.data
	const result =
		input.intent === 'create-fixture'
			? await createFixture(userId, { ...input, breakerId: null })
			: input.intent === 'update-fixture'
				? await updateFixture(userId, { ...input, breakerId: null })
				: await deleteFixture(userId, input)
	return result.ok
		? data({ status: 'success' } satisfies FormResult)
		: failureData(result)
}

/**
 * Switching off a breaker often takes the Wi-Fi with it. Report that beside the
 * form, rather than replacing the page and losing the ticks.
 */
export async function clientAction({ serverAction }: Route.ClientActionArgs) {
	try {
		return await serverAction()
	} catch (error) {
		// What fetch throws when the server can't be reached
		if (!(error instanceof TypeError)) throw error
		return data(
			{
				status: 'error',
				fieldErrors: {},
				formErrors: [
					'Couldn’t reach Breaker Buddy, so nothing was saved. If this breaker powers your Wi-Fi, turn it back on, wait a moment and save again.',
				],
			} satisfies FormResult,
			// An error status also stops the page from reloading its data
			{ status: 503 },
		)
	}
}

type LoaderData = Route.ComponentProps['loaderData']
type MapBreaker = LoaderData['panel']['breakers'][number]
type MapFixture = LoaderData['fixtures'][number]

export default function MapCircuitsRoute({
	loaderData,
	actionData,
}: Route.ComponentProps) {
	const { panel, fixtures, roomNames, username } = loaderData
	const searchParams = new URLSearchParams(useLocation().search)
	const panelHref = `/users/${username}/panels/${panel.id}`
	const order = mappingOrder(panel.breakers, panel.layout)
	const current = findSlot(searchParams.get('slot'), panel)?.breaker
	const step = order.find((breaker) => breaker.id === current?.id)
	const last = findSlot(searchParams.get('last'), panel)?.breaker
	const unmapped = fixtures.filter((fixture) => !fixture.breaker)

	return (
		<div className="mx-auto w-full max-w-xl flex-1 px-4 pt-6 pb-12 sm:px-8">
			<Link
				to={step ? `${panelHref}/map` : panelHref}
				defaultShouldRevalidate={!step}
				className="text-muted-foreground hover:text-foreground mb-4 inline-flex items-center text-sm"
			>
				<Icon name="arrow-left" className="mr-2 size-4" />
				{step ? 'All circuits' : `Back to ${panel.label}`}
			</Link>
			{step ? (
				<MappingStep
					// A fresh form for each breaker
					key={step.id}
					breaker={step}
					last={last?.id === step.id ? undefined : last}
					next={nextUnmapped(order, step.id)}
					fixtures={fixtures}
					roomNames={roomNames}
					panelId={panel.id}
					mapHref={`${panelHref}/map`}
					progress={<Progress order={order} unmappedCount={unmapped.length} />}
					errors={
						actionData?.status === 'error'
							? [
									...actionData.formErrors,
									...Object.values(actionData.fieldErrors).flatMap(
										(messages) => messages ?? [],
									),
								]
							: []
					}
				/>
			) : (
				<MappingOverview
					panel={panel}
					order={order}
					last={last}
					unmapped={unmapped}
					roomNames={roomNames}
					username={username}
				/>
			)}
		</div>
	)
}

function Progress({
	order,
	unmappedCount,
}: {
	order: MapBreaker[]
	unmappedCount: number
}) {
	const mapped = order.filter(isMapped).length
	return (
		<div className="mt-3">
			<div aria-hidden className="bg-panel h-2 overflow-hidden rounded-full">
				<div
					className="bg-protection h-full"
					style={{ width: `${(mapped / Math.max(order.length, 1)) * 100}%` }}
				/>
			</div>
			<p className="text-muted-foreground mt-1.5 text-sm">
				{mapped} of {count(order.length, 'breaker')} mapped
				{unmappedCount > 0
					? ` · ${count(unmappedCount, 'thing')} still to find`
					: ''}
			</p>
		</div>
	)
}

/** Stable, so React runs it once, when the heading appears. */
function focusHeading(element: HTMLElement | null) {
	element?.focus({ preventScroll: true })
}

function MappingStep({
	breaker,
	last,
	next,
	fixtures,
	roomNames,
	panelId,
	mapHref,
	progress,
	errors,
}: {
	breaker: MapBreaker
	last?: MapBreaker
	next: MapBreaker | null
	fixtures: MapFixture[]
	roomNames: string[]
	panelId: string
	mapHref: string
	progress: React.ReactNode
	errors: string[]
}) {
	const navigation = useNavigation()
	const saving = navigation.formData?.get('intent') === 'map-breaker'
	// Announce each new step to screen readers, but leave focus alone on load
	const arrivedInApp = useLocation().key !== 'default'
	const here = fixtures.filter((f) => f.breaker?.id === breaker.id)
	const elsewhere = fixtures.filter(
		(f) => f.breaker && f.breaker.id !== breaker.id,
	)
	const likely = groupByRoom(
		fixtures.filter((f) => !f.breaker || f.breaker.id === breaker.id),
	)
	const slot = breakerSlotName(breaker).toLowerCase()

	return (
		<Form method="post">
			<input type="hidden" name="intent" value="map-breaker" />
			<input type="hidden" name="breakerId" value={breaker.id} />
			{here.map((fixture) => (
				<input
					key={fixture.id}
					type="hidden"
					name="previousFixtureIds"
					value={fixture.id}
				/>
			))}

			<h1
				ref={arrivedInApp ? focusHeading : undefined}
				tabIndex={-1}
				className="text-2xl font-bold tracking-tight outline-none"
			>
				{last
					? `Turn ${breakerSlotName(last).toLowerCase()} back on, then turn off ${slot}`
					: `Turn off ${slot}`}
			</h1>
			{progress}

			<div className="border-panel-border bg-panel mt-4 rounded-xl border-2 p-2.5">
				<BreakerStrip breaker={breaker} />
			</div>

			<h2 className="mt-6 text-lg font-semibold">What went dark?</h2>
			{likely.length === 0 ? (
				<p className="text-muted-foreground mt-1 text-sm">
					Add each light, outlet and appliance that lost power.
				</p>
			) : (
				likely.map(({ room, fixtures }) => (
					<FixtureGroup
						key={room}
						// One group without a room needs no heading
						title={room || (likely.length > 1 ? 'No room' : null)}
					>
						{fixtures.map((fixture) => (
							<FixtureCheckbox
								key={fixture.id}
								fixture={fixture}
								defaultChecked={!!fixture.breaker}
							/>
						))}
					</FixtureGroup>
				))
			)}

			<NewFixtures roomNames={roomNames} />

			{elsewhere.length > 0 ? (
				<details className="mt-6">
					<summary className="cursor-pointer py-1 text-sm font-medium">
						On another breaker ({elsewhere.length})
					</summary>
					<p className="text-muted-foreground mt-1 text-sm">
						Tick one that went dark to move it to this breaker.
					</p>
					{groupByRoom(elsewhere).map(({ room, fixtures }) => (
						<FixtureGroup key={room} title={room || 'No room'}>
							{fixtures.map((fixture) => (
								<FixtureCheckbox
									key={fixture.id}
									fixture={fixture}
									detail={
										fixture.breaker
											? [
													fixture.breaker.panel.id === panelId
														? null
														: fixture.breaker.panel.label,
													breakerSlotName(fixture.breaker),
												]
													.filter(Boolean)
													.join(' · ')
											: undefined
									}
								/>
							))}
						</FixtureGroup>
					))}
				</details>
			) : null}

			<Field
				className="mt-6"
				labelProps={{ children: 'Breaker label (optional)' }}
				inputProps={{
					name: 'label',
					placeholder: 'e.g., Kitchen outlets',
					defaultValue: breaker.label ?? '',
					maxLength: BREAKER_LABEL_MAX,
					autoComplete: 'off',
				}}
			/>

			{/* Within thumb's reach, however long the list is; on phones, above the
			    tab bar */}
			<div className="bg-background sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] -mx-4 border-t px-4 py-3 sm:bottom-0 sm:-mx-8 sm:px-8">
				<div role="alert">
					<ErrorList errors={errors} />
				</div>
				<div className="mt-1 flex gap-2">
					{next ? (
						<Button asChild variant="outline" size="lg">
							<Link
								to={`${mapHref}?slot=${slotKey(next)}`}
								// Everything is loaded already, so this works without Wi-Fi
								defaultShouldRevalidate={false}
							>
								Skip
							</Link>
						</Button>
					) : null}
					<StatusButton
						type="submit"
						size="lg"
						className="flex-1"
						status={saving ? 'pending' : 'idle'}
						disabled={saving}
					>
						{next ? 'Save and next' : 'Save and finish'}
					</StatusButton>
				</div>
			</div>
		</Form>
	)
}

/** A breaker as the panel drawing shows it: black, with its slot and size. */
function BreakerStrip({
	breaker,
	status,
}: {
	breaker: MapBreaker
	status?: React.ReactNode
}) {
	const label = breaker.label ?? breaker.subpanel?.label
	const number =
		breaker.positionEnd != null
			? `${breaker.position}–${breaker.positionEnd}`
			: slotKey(breaker)
	return (
		<span className="bg-breaker text-breaker-foreground relative flex min-h-12 items-center gap-3 overflow-hidden rounded-md px-3 py-1.5 text-left text-sm">
			{breaker.subpanel ? (
				<span
					aria-hidden
					className="bg-feeder absolute inset-y-0 left-0 w-1.5"
				/>
			) : null}
			<span className="text-breaker-muted min-w-9 shrink-0 tabular-nums">
				<span className="sr-only">Slot </span>
				{number}
			</span>
			<span className="min-w-0 flex-1">
				<span
					className={cn(
						'line-clamp-2 leading-tight font-semibold wrap-break-word',
						!label && 'text-breaker-muted font-normal',
					)}
				>
					{label ?? 'Unlabeled'}
				</span>
				{status ? (
					<span className="text-breaker-muted block text-xs">{status}</span>
				) : null}
			</span>
			<span className="bg-breaker-size text-breaker-size-foreground shrink-0 rounded-sm px-1.5 py-0.5 text-xs font-bold tabular-nums">
				{breaker.amperage}
				<span className="sr-only"> amps</span>
			</span>
		</span>
	)
}

function FixtureGroup({
	title,
	children,
}: {
	title: string | null
	children: React.ReactNode
}) {
	const id = useId()
	return (
		<div className="mt-3">
			{title ? (
				<h3 id={id} className="text-muted-foreground mb-1 text-sm font-medium">
					{title}
				</h3>
			) : null}
			<ul
				aria-labelledby={title ? id : undefined}
				className="bg-card divide-y rounded-lg border"
			>
				{children}
			</ul>
		</div>
	)
}

function FixtureCheckbox({
	fixture,
	detail,
	defaultChecked,
}: {
	fixture: MapFixture
	detail?: string
	defaultChecked?: boolean
}) {
	return (
		<li>
			<label className="flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2">
				<input
					type="checkbox"
					name="fixtureIds"
					value={fixture.id}
					defaultChecked={defaultChecked}
					className="accent-primary size-5 shrink-0"
				/>
				<span className="min-w-0 wrap-anywhere">
					{fixture.name}
					{detail ? (
						<span className="text-muted-foreground block text-sm">
							{detail}
						</span>
					) : null}
				</span>
			</label>
		</li>
	)
}

/**
 * Things that went dark and aren't on the list. They're kept in the form and
 * saved with the ticks, so adding them doesn't need a connection.
 */
function NewFixtures({ roomNames }: { roomNames: string[] }) {
	const [added, setAdded] = useState<
		Array<{ key: number; name: string; room: string }>
	>([])
	const nameRef = useRef<HTMLInputElement>(null)
	const roomRef = useRef<HTMLInputElement>(null)
	const listId = useId()

	function add() {
		const name = nameRef.current?.value.trim()
		const room = roomRef.current?.value.trim() ?? ''
		if (name) {
			setAdded((rows) => [
				...rows,
				{ key: (rows.at(-1)?.key ?? 0) + 1, name, room },
			])
			nameRef.current!.value = ''
		}
		// The room stays, since the next thing is often in the same one
		nameRef.current?.focus()
	}

	function addOnEnter(event: React.KeyboardEvent) {
		if (event.key !== 'Enter') return
		// Not the whole form
		event.preventDefault()
		add()
	}

	return (
		<fieldset className="mt-6">
			<legend className="mb-2 text-sm font-medium">
				Something that isn’t listed
			</legend>
			{added.length > 0 ? (
				<ul className="bg-card mb-2 divide-y rounded-lg border">
					{added.map((row) => (
						<li
							key={row.key}
							className="flex items-center gap-3 py-1 pr-1 pl-4"
						>
							<input type="hidden" name="newName" value={row.name} />
							<input type="hidden" name="newRoom" value={row.room} />
							<Icon name="check" className="text-primary size-5 shrink-0" />
							<span className="min-w-0 flex-1 wrap-anywhere">
								{row.name}
								{row.room ? (
									<span className="text-muted-foreground block text-sm">
										{row.room}
									</span>
								) : null}
							</span>
							<Button
								type="button"
								variant="ghost"
								size="icon"
								onClick={() =>
									setAdded((rows) => rows.filter((r) => r.key !== row.key))
								}
							>
								<Icon name="cross-1">
									<span className="sr-only">Remove {row.name}</span>
								</Icon>
							</Button>
						</li>
					))}
				</ul>
			) : null}
			{/* Submitted too, in case Save is pressed before Add */}
			<div className="flex gap-2">
				<Input
					ref={nameRef}
					name="newName"
					aria-label="Name"
					placeholder="Light, outlet…"
					maxLength={FIXTURE_NAME_MAX}
					autoComplete="off"
					onKeyDown={addOnEnter}
				/>
				<Input
					ref={roomRef}
					name="newRoom"
					aria-label="Room"
					placeholder="Room"
					list={listId}
					maxLength={ROOM_NAME_MAX}
					autoComplete="off"
					onKeyDown={addOnEnter}
					className="max-w-36"
				/>
				<Button type="button" variant="outline" onClick={add}>
					Add
				</Button>
			</div>
			<RoomList id={listId} roomNames={roomNames} />
		</fieldset>
	)
}

function RoomList({ id, roomNames }: { id: string; roomNames: string[] }) {
	return (
		<datalist id={id}>
			{roomNames.map((name) => (
				<option key={name} value={name} />
			))}
		</datalist>
	)
}

function MappingOverview({
	panel,
	order,
	last,
	unmapped,
	roomNames,
	username,
}: {
	panel: LoaderData['panel']
	order: MapBreaker[]
	last?: MapBreaker
	unmapped: MapFixture[]
	roomNames: string[]
	username: string
}) {
	const next = nextUnmapped(order)
	const feeders = panel.breakers.filter((breaker) => breaker.subpanel)
	const panelsHref = `/users/${username}/panels`
	const mapHref = `${panelsHref}/${panel.id}/map`

	return (
		<>
			<h1 className="text-3xl font-bold tracking-tight">Map circuits</h1>
			{order.length === 0 ? (
				<p className="text-muted-foreground mt-3">
					{panel.label} has no breakers to map yet.{' '}
					<Link to={`${panelsHref}/${panel.id}`} className="underline">
						Add its breakers
					</Link>{' '}
					first.
				</p>
			) : (
				<>
					<Progress order={order} unmappedCount={unmapped.length} />
					{next ? (
						<>
							<p className="mt-4">
								Turn off one breaker at a time and tick what went dark.
							</p>
							<p className="text-muted-foreground mt-1 text-sm">
								Shut down computers first. If a breaker takes out your Wi-Fi,
								keep ticking, then turn it back on before you save.
							</p>
							<Button asChild size="lg" className="mt-4 w-full">
								<Link
									to={`${mapHref}?slot=${slotKey(next)}`}
									defaultShouldRevalidate={false}
								>
									{order.some(isMapped) ? 'Continue' : 'Start'} with{' '}
									{breakerSlotName(next).toLowerCase()}
								</Link>
							</Button>
						</>
					) : (
						<p className="mt-4" role="status">
							{last
								? `Turn ${breakerSlotName(last).toLowerCase()} back on. `
								: ''}
							Every breaker in {panel.label} is mapped.
							{unmapped.length > 0
								? ' Anything still to find below may be on another panel.'
								: ''}
						</p>
					)}
				</>
			)}

			<UnmappedFixtures fixtures={unmapped} roomNames={roomNames} />

			{order.length > 0 ? (
				<section aria-labelledby="breakers-heading" className="mt-8">
					<h2 id="breakers-heading" className="mb-2 text-lg font-semibold">
						Breakers
					</h2>
					<ul className="border-panel-border bg-panel space-y-1.5 rounded-xl border-2 p-2.5">
						{order.map((breaker) => (
							<li key={breaker.id}>
								<Link
									to={`${mapHref}?slot=${slotKey(breaker)}`}
									defaultShouldRevalidate={false}
									className="focus-visible:ring-ring block rounded-md focus-visible:ring-4 focus-visible:outline-none"
								>
									<BreakerStrip
										breaker={breaker}
										status={
											breaker.fixtures.length > 0 ? (
												breaker.fixtures.map((f) => f.name).join(', ')
											) : breaker.mappedAt ? (
												'Nothing found'
											) : (
												<span className="text-feeder">Not mapped yet</span>
											)
										}
									/>
								</Link>
							</li>
						))}
						{feeders.map((breaker) => (
							<li key={breaker.id}>
								<Link
									to={`${panelsHref}/${breaker.subpanel!.id}/map`}
									className="focus-visible:ring-ring block rounded-md focus-visible:ring-4 focus-visible:outline-none"
								>
									<BreakerStrip
										breaker={breaker}
										status={`Map ${breaker.subpanel!.label} →`}
									/>
								</Link>
							</li>
						))}
					</ul>
				</section>
			) : null}
		</>
	)
}

/** What is known to exist but not yet on a breaker, with a form to add more. */
function UnmappedFixtures({
	fixtures,
	roomNames,
}: {
	fixtures: MapFixture[]
	roomNames: string[]
}) {
	const fetcher = useFetcher<FormResult>()
	const errors = fetcher.data?.status === 'error' ? fetcher.data : undefined
	const nameRef = useRef<HTMLInputElement>(null)
	const listId = useId()
	return (
		<section aria-labelledby="unmapped-heading" className="mt-8">
			<h2 id="unmapped-heading" className="text-lg font-semibold">
				Still to find
			</h2>
			<p className="text-muted-foreground text-sm">
				{fixtures.length === 0
					? 'Walk around and list your lights, outlets and appliances, then tick them off as you go. Or skip this and add things as they go dark.'
					: 'These aren’t on a breaker yet.'}
			</p>
			{groupByRoom(fixtures).map(({ room, fixtures }, _, groups) => (
				<FixtureGroup
					key={room}
					title={room || (groups.length > 1 ? 'No room' : null)}
				>
					{fixtures.map((fixture) => (
						<li
							key={fixture.id}
							className="flex items-center justify-between gap-2 py-1 pr-1 pl-4"
						>
							<span className="min-w-0 wrap-anywhere">{fixture.name}</span>
							<span className="text-muted-foreground flex shrink-0">
								<FixtureFormDialog
									fixture={fixture}
									roomNames={roomNames}
									trigger={
										<Button variant="ghost" size="icon">
											<Icon name="pencil-1">
												<span className="sr-only">Edit {fixture.name}</span>
											</Icon>
										</Button>
									}
								/>
								<DeleteFixtureDialog
									fixture={fixture}
									trigger={
										<Button variant="ghost" size="icon">
											<Icon name="trash">
												<span className="sr-only">Delete {fixture.name}</span>
											</Icon>
										</Button>
									}
								/>
							</span>
						</li>
					))}
				</FixtureGroup>
			))}
			<fetcher.Form
				method="post"
				className="mt-3 flex gap-2"
				onSubmit={() => {
					// Once the form has been read, ready for the next in the same room
					setTimeout(() => {
						if (!nameRef.current) return
						nameRef.current.value = ''
						nameRef.current.focus()
					})
				}}
			>
				<input type="hidden" name="intent" value="create-fixture" />
				<Input
					ref={nameRef}
					name="name"
					aria-label="Name"
					placeholder="Light, outlet…"
					required
					maxLength={FIXTURE_NAME_MAX}
					autoComplete="off"
				/>
				<Input
					name="room"
					aria-label="Room"
					placeholder="Room"
					list={listId}
					maxLength={ROOM_NAME_MAX}
					autoComplete="off"
					className="max-w-36"
				/>
				<Button type="submit" variant="outline">
					Add
				</Button>
			</fetcher.Form>
			<RoomList id={listId} roomNames={roomNames} />
			<ErrorList
				errors={[
					...(errors?.fieldErrors.name ?? []),
					...(errors?.fieldErrors.room ?? []),
					...(errors?.formErrors ?? []),
				]}
			/>
		</section>
	)
}

function count(n: number, noun: string) {
	return `${n} ${noun}${n === 1 ? '' : 's'}`
}

export const meta: Route.MetaFunction = ({ loaderData }) => [
	{
		title: loaderData
			? `Map circuits · ${loaderData.panel.label} | Breaker Buddy`
			: 'Map circuits | Breaker Buddy',
	},
]
