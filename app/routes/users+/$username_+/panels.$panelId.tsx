import { useState } from 'react'
import {
	data,
	Link,
	redirect,
	useLocation,
	useSearchParams,
} from 'react-router'
import {
	BreakerEditor,
	type PaneState,
} from '#app/components/breaker-editor.tsx'
import { DeletePanelDialog } from '#app/components/delete-panel-dialog.tsx'
import { useMoveBreakers } from '#app/components/move-breaker.tsx'
import {
	PanelLayout,
	PanelLegend,
	slotElementId,
	type SlotSelection,
} from '#app/components/panel-layout.tsx'
import {
	LoadEstimatePanel,
	PanelWarnings,
} from '#app/components/panel-checks.tsx'
import { PanelFormModal } from '#app/components/panel-form-modal.tsx'
import { PanelNotes } from '#app/components/panel-notes.tsx'
import { PanelPhotos } from '#app/components/panel-photos.tsx'
import { SharePanelDialog } from '#app/components/share-panel-dialog.tsx'
import { Button } from '#app/components/ui/button.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import { type Placement } from '#app/utils/breaker-moves.ts'
import { occupiedSlots } from '#app/utils/breaker-rules.ts'
import { prisma } from '#app/utils/db.server.ts'
import { getPanelChecks } from '#app/utils/load-checks.server.ts'
import { cn } from '#app/utils/misc.tsx'
import { findSlot, slotKey } from '#app/utils/panel-slots.ts'
import { type FormResult } from '#app/utils/panel-validation.ts'
import {
	changeBreaker,
	deletePanel,
	failureData,
	getFixtureFormOptions,
	isShareIntent,
	placeBreakers,
	updatePanel,
	updatePanelNotes,
	updatePanelShare,
} from '#app/utils/panels.server.ts'
import { getShareUrl } from '#app/utils/share.server.ts'
import { type Route } from './+types/panels.$panelId.ts'

const photoList = {
	orderBy: { createdAt: 'asc' },
	select: { id: true, caption: true },
} as const

export async function loader({ request, params }: Route.LoaderArgs) {
	const userId = await requireUserId(request)

	const panel = await prisma.panel.findFirst({
		where: {
			id: params.panelId,
			ownerId: userId, // Ensure user owns this panel
		},
		include: {
			breakers: {
				orderBy: [{ position: 'asc' }, { subPosition: 'asc' }],
				include: {
					fixtures: {
						orderBy: { name: 'asc' },
						select: {
							id: true,
							name: true,
							watts: true,
							room: { select: { id: true, name: true } },
						},
					},
					subpanel: { select: { id: true, label: true } },
					photos: photoList,
				},
			},
			photos: photoList,
			fedBy: { select: { panel: { select: { id: true, label: true } } } },
		},
	})

	if (!panel) {
		throw new Response('Panel not found', { status: 404 })
	}

	// The user's other panels, for choosing what a feeder breaker supplies
	const subpanelOptions = (
		await prisma.panel.findMany({
			where: { ownerId: userId, id: { not: panel.id } },
			orderBy: { label: 'asc' },
			select: {
				id: true,
				label: true,
				panelAmperage: true,
				fedBy: { select: { id: true } },
			},
		})
	).map(({ fedBy, ...option }) => ({ ...option, fedById: fedBy?.id ?? null }))

	const { shareToken, ...rest } = panel
	return data({
		panel: rest,
		shareUrl: shareToken ? getShareUrl(request, shareToken) : null,
		subpanelOptions,
		...(await getPanelChecks(userId, panel.id)),
		...(await getFixtureFormOptions(userId)),
		username: params.username,
	})
}

export async function action({ request, params }: Route.ActionArgs) {
	const userId = await requireUserId(request)
	const formData = await request.formData()
	const intent = formData.get('intent')

	if (intent === 'update-panel') {
		const result = await updatePanel(
			userId,
			params.panelId,
			Object.fromEntries(formData),
		)
		return result.ok
			? data({ status: 'success' } satisfies FormResult)
			: failureData(result)
	}
	if (intent === 'delete-panel') {
		const result = await deletePanel(userId, params.panelId)
		return result.ok
			? redirect(`/users/${params.username}/panels`)
			: failureData(result)
	}
	if (intent === 'update-panel-notes') {
		const result = await updatePanelNotes(
			userId,
			params.panelId,
			formData.get('notes'),
		)
		return result.ok
			? data({ status: 'success' } satisfies FormResult)
			: failureData(result)
	}
	if (isShareIntent(intent)) {
		const result = await updatePanelShare(userId, params.panelId, intent)
		return result.ok
			? data({ status: 'success' } satisfies FormResult)
			: failureData(result)
	}

	if (intent === 'place-breakers') {
		const result = await placeBreakers(
			userId,
			params.panelId,
			parseJson(formData.get('placements')),
		)
		return result.ok
			? data({ status: 'success' } satisfies FormResult)
			: failureData(result)
	}

	const result = await changeBreaker(userId, params.panelId, {
		...Object.fromEntries(formData),
		isOccupied: formData.get('isOccupied') === 'on',
		gfci: formData.get('gfci') === 'on',
		afci: formData.get('afci') === 'on',
	})
	return result.ok
		? data({ status: 'success' } satisfies FormResult)
		: failureData(result)
}

function parseJson(value: FormDataEntryValue | null): unknown {
	try {
		return JSON.parse(String(value))
	} catch {
		return null
	}
}

export default function PanelDetailRoute({ loaderData }: Route.ComponentProps) {
	const {
		panel: savedPanel,
		shareUrl,
		subpanelOptions,
		breakerOptions,
		roomNames,
		warnings,
		loadEstimate,
		username,
	} = loaderData
	const panelsPath = `/users/${username}/panels`
	const panelHref = `${panelsPath}/${savedPanel.id}`
	const { breakers, move, saving } = useMoveBreakers({
		breakers: savedPanel.breakers,
		panelHref,
		onPlace: followBreaker,
	})
	const panel = { ...savedPanel, breakers }

	const location = useLocation()
	const [searchParams, setSearchParams] = useSearchParams()
	const slotParam = searchParams.get('slot')
	const selection = findSlot(slotParam, panel)
	const selectedKey = selection ? slotKey(selection) : null
	// Set when the user picks a slot, so opening a link doesn't move focus
	const [pickedKey, setPickedKey] = useState<string | null>(null)

	const usedSlots = new Set(panel.breakers.flatMap(occupiedSlots)).size
	const freeSlots = panel.breakerCount - usedSlots
	const fixtureCount = panel.breakers.reduce(
		(total, breaker) => total + breaker.fixtures.length,
		0,
	)
	// By what was asked for, not what is there now: slot 5 stays the same slot
	// when a tandem is added and it becomes 5A. A pane whose breaker moves keeps
	// its key, so unsaved changes move with it.
	const paneKey = (location.state as PaneState)?.pane ?? slotParam ?? ''

	function openSlot(key: string | null, pane = `${key}-${Date.now()}`) {
		void setSearchParams(
			(params) => {
				if (key) params.set('slot', key)
				else params.delete('slot')
				return params
			},
			{
				// Back closes the pane, however many slots were looked at
				replace: selectedKey !== null,
				preventScrollReset: true,
				state: { pane } satisfies PaneState,
				// The page already has everything the pane shows
				defaultShouldRevalidate: false,
			},
		)
	}

	function handleSelect(slot: SlotSelection) {
		const key = slotKey(slot)
		setPickedKey(key)
		openSlot(key)
	}

	/** Keeps the pane on its breaker when that goes to another slot. */
	function followBreaker(placements: Placement[]) {
		const place = placements.find((p) => p.id === selection?.breaker?.id)
		if (!place) return () => {}
		openSlot(slotKey(place), paneKey)
		return () => openSlot(selectedKey, paneKey)
	}

	function handleClose() {
		openSlot(null)
		if (selectedKey) {
			document.getElementById(slotElementId(selectedKey))?.focus()
		}
	}

	return (
		<div className="flex-1 lg:grid lg:grid-cols-[minmax(0,1fr)_24rem] xl:grid-cols-[minmax(0,1fr)_26rem]">
			<div
				className={cn(
					'px-4 pt-6 pb-12 sm:px-8',
					// Room to scroll the last slots clear of the pane
					selection && 'max-lg:pb-[70dvh]',
				)}
			>
				<div className="mx-auto max-w-5xl">
					<Link
						to={panelsPath}
						className="text-muted-foreground hover:text-foreground mb-4 inline-flex items-center text-sm"
					>
						<Icon name="arrow-left" className="mr-2 size-4" />
						Back to Panels
					</Link>
					<div className="mb-5 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
						<div className="min-w-0">
							<h1 className="text-3xl font-bold tracking-tight wrap-anywhere">
								{panel.label}
							</h1>
							<p className="text-muted-foreground mt-1 text-sm">
								{[
									panel.location,
									`${panel.panelAmperage}A`,
									freeSlots === 0
										? 'No slots free'
										: `${freeSlots} slot${freeSlots === 1 ? '' : 's'} free`,
								]
									.filter(Boolean)
									.join(' · ')}
							</p>
							{panel.fedBy ? (
								<p className="text-muted-foreground text-sm">
									Fed from{' '}
									<Link
										to={`${panelsPath}/${panel.fedBy.panel.id}`}
										className="underline"
									>
										{panel.fedBy.panel.label}
									</Link>
								</p>
							) : null}
						</div>
						<div className="flex flex-wrap gap-2">
							<Button asChild variant="outline" size="sm">
								<Link to={`${panelHref}/fill`}>
									<Icon name="pencil-2">Quick fill</Icon>
								</Link>
							</Button>
							<Button asChild variant="outline" size="sm">
								<Link to={`${panelHref}/map`}>
									<Icon name="lightning-bolt">Map circuits</Icon>
								</Link>
							</Button>
							<Button asChild variant="outline" size="sm">
								<Link to={`${panelHref}/directory`}>
									<Icon name="file-text">Print directory</Icon>
								</Link>
							</Button>
							<SharePanelDialog
								panel={{
									id: panel.id,
									label: panel.label,
									shareDetails: panel.shareDetails,
								}}
								shareUrl={shareUrl}
								printHref={`${panelHref}/qr`}
								trigger={
									<Button variant="outline" size="sm">
										<Icon name="link-2">{shareUrl ? 'Shared' : 'Share'}</Icon>
									</Button>
								}
							/>
							<PanelFormModal
								panel={panel}
								trigger={
									<Button variant="outline" size="sm">
										<Icon name="pencil-1">Edit</Icon>
									</Button>
								}
							/>
							<DeletePanelDialog
								panel={{
									label: panel.label,
									location: panel.location,
									breakerCount: panel.breakers.length,
									fixtureCount,
									photoCount: panel.photos.length,
									fedBy: panel.fedBy
										? { panelLabel: panel.fedBy.panel.label }
										: null,
								}}
								trigger={
									<Button variant="outline" size="sm">
										<Icon name="trash">Delete</Icon>
									</Button>
								}
							/>
						</div>
					</div>

					<PanelLayout
						panel={panel}
						onSelect={handleSelect}
						onMove={saving ? undefined : move}
						selectedSlot={selectedKey ?? undefined}
						warnedBreakerIds={
							new Set(
								warnings
									.filter((warning) => warning.level === 'warning')
									.map((warning) => warning.breakerId),
							)
						}
					/>
					<PanelLegend className="mt-3" />
					<PanelWarnings
						warnings={warnings}
						onSelect={(breakerId) => {
							const breaker = panel.breakers.find((b) => b.id === breakerId)
							if (breaker) handleSelect({ ...breaker, breaker })
						}}
						className="mt-8"
					/>
					{loadEstimate ? (
						<LoadEstimatePanel estimate={loadEstimate} className="mt-8" />
					) : null}

					<div className="mt-10 grid gap-8 sm:grid-cols-2">
						<PanelNotes key={panel.id} action={panelHref} notes={panel.notes} />
						<PanelPhotos target={{ panelId: panel.id }} photos={panel.photos} />
					</div>
				</div>
			</div>

			<aside
				aria-label="Selected slot"
				onKeyDown={(event) => {
					if (
						event.key === 'Escape' &&
						selection &&
						// Dialogs opened from the pane handle their own Escape
						event.currentTarget.contains(event.target as Node)
					) {
						handleClose()
					}
				}}
				className={cn(
					'bg-card lg:border-l',
					selection
						? 'max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-50 max-lg:max-h-[65dvh] max-lg:overflow-y-auto max-lg:overscroll-contain max-lg:rounded-t-xl max-lg:border-t max-lg:pb-[env(safe-area-inset-bottom)] max-lg:shadow-[0_-8px_24px_rgb(0_0_0/0.2)]'
						: 'max-lg:hidden',
				)}
			>
				<div className="lg:sticky lg:top-0 lg:max-h-dvh lg:overflow-y-auto">
					{selection && selectedKey ? (
						<BreakerEditor
							key={paneKey}
							paneKey={paneKey}
							selection={selection}
							panelHref={panelHref}
							defaultBreakerSize={panel.defaultBreakerSize}
							panelAmperage={panel.panelAmperage}
							panel={panel}
							onMove={saving ? undefined : move}
							subpanelOptions={subpanelOptions}
							breakerOptions={breakerOptions}
							roomNames={roomNames}
							focusOnOpen={pickedKey === slotParam}
							onClose={handleClose}
						/>
					) : (
						<p className="text-muted-foreground p-6 text-sm">
							{panel.breakers.length === 0 ? (
								<>
									Pick a slot to add this panel’s first breaker, or{' '}
									<Link to={`${panelHref}/fill`} className="underline">
										fill in the whole panel
									</Link>
									.
								</>
							) : (
								'Pick a breaker to see what it powers and edit it, or an empty slot to add one. Drag a breaker to move it.'
							)}
						</p>
					)}
				</div>
			</aside>
		</div>
	)
}

export const meta: Route.MetaFunction = ({ loaderData, params }) => {
	const panel = loaderData?.panel
	return [
		{
			title: panel
				? `${panel.label} | ${params.username}'s Panels | Breaker Buddy`
				: 'Panel | Breaker Buddy',
		},
		{
			name: 'description',
			content: panel
				? `Details for ${panel.label} electrical panel`
				: 'Panel details',
		},
	]
}
