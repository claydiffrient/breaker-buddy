import { useState } from 'react'
import { data, Link, redirect, useFetcher } from 'react-router'
import { BreakerModal } from '#app/components/breaker-modal.tsx'
import { DeletePanelDialog } from '#app/components/delete-panel-dialog.tsx'
import {
	PanelLayout,
	type SlotSelection,
} from '#app/components/panel-layout.tsx'
import { PanelFormModal } from '#app/components/panel-form-modal.tsx'
import { SharePanelDialog } from '#app/components/share-panel-dialog.tsx'
import { Button } from '#app/components/ui/button.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import {
	BREAKER_TYPE_LABELS,
	breakerProtection,
	isBreakerType,
	occupiedSlots,
} from '#app/utils/breaker-rules.ts'
import { prisma } from '#app/utils/db.server.ts'
import { cn } from '#app/utils/misc.tsx'
import { type FormResult } from '#app/utils/panel-validation.ts'
import {
	changeBreaker,
	deletePanel,
	failureData,
	isShareIntent,
	updatePanel,
	updatePanelShare,
} from '#app/utils/panels.server.ts'
import { getShareUrl } from '#app/utils/share.server.ts'
import { type Route } from './+types/panels.$panelId.ts'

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
					fixtures: { select: { id: true } },
					subpanel: { select: { id: true, label: true } },
				},
			},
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
			select: { id: true, label: true, fedBy: { select: { id: true } } },
		})
	).map((p) => ({ id: p.id, label: p.label, fedById: p.fedBy?.id ?? null }))

	const { shareToken, ...rest } = panel
	return data({
		panel: rest,
		shareUrl: shareToken ? getShareUrl(request, shareToken) : null,
		subpanelOptions,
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
	if (isShareIntent(intent)) {
		const result = await updatePanelShare(userId, params.panelId, intent)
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

export default function PanelDetailRoute({ loaderData }: Route.ComponentProps) {
	const { panel, shareUrl, subpanelOptions, username } = loaderData
	const fetcher = useFetcher<FormResult>()
	const [selection, setSelection] = useState<{
		slot: SlotSelection
		// The fetcher result present when the modal opened, so only results of
		// submissions made from this modal session affect it
		dataAtOpen: FormResult | undefined
	} | null>(null)

	const result =
		selection && fetcher.data !== selection.dataAtOpen
			? fetcher.data
			: undefined
	// Close once a submission from this modal succeeds
	const modalOpen =
		selection !== null &&
		!(fetcher.state === 'idle' && result?.status === 'success')

	const handleSelect = (slot: SlotSelection) => {
		setSelection({ slot, dataAtOpen: fetcher.data })
	}

	const usedSlots = new Set(panel.breakers.flatMap(occupiedSlots)).size
	const fixtureCount = panel.breakers.reduce(
		(total, breaker) => total + breaker.fixtures.length,
		0,
	)
	const panelsPath = `/users/${username}/panels`

	return (
		<div className="container pt-8 pb-12 sm:pt-12">
			<div className="mb-6">
				<Link
					to={panelsPath}
					className="text-muted-foreground hover:text-foreground mb-4 inline-flex items-center text-sm"
				>
					<Icon name="arrow-left" className="mr-2 size-4" />
					Back to Panels
				</Link>
				<div className="flex flex-wrap items-start justify-between gap-4">
					<div>
						<h1 className="text-h2 sm:text-h1 mb-1">{panel.label}</h1>
						{panel.location ? (
							<p className="text-muted-foreground">{panel.location}</p>
						) : null}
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
							<Link to={`${panelsPath}/${panel.id}/directory`}>
								<Icon name="file-text">Print directory</Icon>
							</Link>
						</Button>
						<SharePanelDialog
							panel={{ id: panel.id, label: panel.label }}
							shareUrl={shareUrl}
							printHref={`${panelsPath}/${panel.id}/qr`}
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
			</div>

			<dl className="mb-8 grid grid-cols-3 gap-3">
				<Stat label="Installed breakers" value={panel.breakers.length} />
				<Stat label="Available slots" value={panel.breakerCount - usedSlots} />
				<Stat label="Connected fixtures" value={fixtureCount} />
			</dl>

			<div className="grid gap-8 lg:grid-cols-3">
				{/* Panel Information */}
				<div className="lg:col-span-1">
					<div className="rounded-lg border p-6">
						<h2 className="mb-4 text-lg font-semibold">Panel Information</h2>
						<dl className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-1">
							<Info label="Orientation" value={panel.orientation} capitalize />
							<Info label="Rows" value={panel.rows} />
							<Info label="Slots" value={panel.breakerCount} />
							<Info label="Layout" value={panel.layout} />
							<Info
								label="Panel amperage"
								value={`${panel.panelAmperage} amps`}
							/>
							<Info
								label="Default breaker size"
								value={`${panel.defaultBreakerSize} amps`}
							/>
						</dl>
					</div>
				</div>

				{/* Panel Layout Visualization */}
				<div className="lg:col-span-2">
					<div className="rounded-lg border p-3 sm:p-6">
						<h2 className="mb-4 text-lg font-semibold">Panel Layout</h2>
						<PanelLayout panel={panel} onSelect={handleSelect} />
					</div>
				</div>
			</div>

			{/* Breakers Section */}
			<div className="mt-8">
				<div className="rounded-lg border p-6">
					<h2 className="mb-4 text-lg font-semibold">Breakers</h2>
					{panel.breakers.length === 0 ? (
						<div className="text-muted-foreground py-8 text-center">
							<p className="mb-2">No breakers added yet</p>
							<p className="text-sm">
								Click a slot in the panel layout to add one.
							</p>
						</div>
					) : (
						<ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
							{panel.breakers.map((breaker) => (
								<li key={breaker.id} className="rounded border">
									<button
										type="button"
										onClick={() =>
											handleSelect({
												position: breaker.position,
												subPosition: breaker.subPosition,
												breaker,
											})
										}
										className="hover:bg-muted/50 focus-visible:ring-primary w-full p-4 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
									>
										<p className="font-medium">
											{breaker.positionEnd != null
												? `Slots ${breaker.position}–${breaker.positionEnd}`
												: `Slot ${breaker.position}${breaker.subPosition}`}
											{breaker.label ? ` · ${breaker.label}` : ''}
										</p>
										<p className="text-muted-foreground text-sm">
											{isBreakerType(breaker.type)
												? BREAKER_TYPE_LABELS[breaker.type]
												: breaker.type}{' '}
											· {breaker.amperage}A{withProtection(breaker)} ·{' '}
											{breaker.isOccupied ? 'Occupied' : 'Not occupied'}
											{breaker.type === 'SUBPANEL_FEEDER'
												? ''
												: ` · ${breaker.fixtures.length} fixture${breaker.fixtures.length !== 1 ? 's' : ''}`}
										</p>
									</button>
									{breaker.subpanel ? (
										<Link
											to={`${panelsPath}/${breaker.subpanel.id}`}
											className="text-primary block px-4 pb-3 text-sm font-medium"
										>
											Feeds {breaker.subpanel.label} →
										</Link>
									) : (
										<Link
											to={`${panelsPath}/${panel.id}/breakers/${breaker.id}`}
											className="text-primary block px-4 pb-3 text-sm font-medium"
										>
											Fixtures ({breaker.fixtures.length}) →
										</Link>
									)}
								</li>
							))}
						</ul>
					)}
				</div>
			</div>

			{selection ? (
				<BreakerModal
					// Remount per slot so form defaults match the selected breaker
					key={`${selection.slot.position}${selection.slot.subPosition}-${selection.slot.breaker?.id ?? 'new'}`}
					open={modalOpen}
					onOpenChange={(open) => {
						if (!open) setSelection(null)
					}}
					fetcher={fetcher}
					result={result?.status === 'error' ? result : undefined}
					selection={selection.slot}
					defaultBreakerSize={panel.defaultBreakerSize}
					panelLayout={panel.layout}
					subpanelOptions={subpanelOptions}
					breakerHref={
						selection.slot.breaker
							? `${panelsPath}/${panel.id}/breakers/${selection.slot.breaker.id}`
							: undefined
					}
					fixtureCount={
						panel.breakers.find((b) => b.id === selection.slot.breaker?.id)
							?.fixtures.length
					}
				/>
			) : null}
		</div>
	)
}

function Stat({ label, value }: { label: string; value: number }) {
	return (
		<div className="rounded-lg border p-3 text-center sm:p-4">
			<dd className="text-2xl font-semibold sm:text-3xl">{value}</dd>
			<dt className="text-muted-foreground text-xs sm:text-sm">{label}</dt>
		</div>
	)
}

function Info({
	label,
	value,
	capitalize,
}: {
	label: string
	value: string | number
	capitalize?: boolean
}) {
	return (
		<div>
			<dt className="font-medium">{label}</dt>
			<dd className={cn('text-muted-foreground', capitalize && 'capitalize')}>
				{value}
			</dd>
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

function withProtection(breaker: { gfci: boolean; afci: boolean }) {
	const protection = breakerProtection(breaker)
	return protection ? ` · ${protection.long}` : ''
}
