import { useState } from 'react'
import { data, Link, redirect, useFetcher } from 'react-router'
import { z } from 'zod'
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
	checkFeeder,
	checkPanelDelete,
	checkPlacement,
	isBreakerType,
	isTwoPole,
	occupiedSlots,
	secondPoleSlot,
} from '#app/utils/breaker-rules.ts'
import { prisma } from '#app/utils/db.server.ts'
import { cn } from '#app/utils/misc.tsx'
import {
	getBreakerSchema,
	PanelSchema,
	type FormResult,
} from '#app/utils/panel-validation.ts'
import { generateShareToken, getShareUrl } from '#app/utils/share.server.ts'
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

	// Verify panel ownership
	const panel = await prisma.panel.findFirst({
		where: { id: params.panelId, ownerId: userId },
		select: { id: true, breakerCount: true },
	})

	if (!panel) {
		throw new Response('Panel not found', { status: 404 })
	}

	const intent = formData.get('intent')
	if (intent === 'update-panel') return updatePanel(panel.id, formData)
	if (intent === 'delete-panel') {
		return deletePanel(panel.id, userId, params.username)
	}
	if (
		intent === 'enable-share' ||
		intent === 'regenerate-share' ||
		intent === 'disable-share'
	) {
		return updateShare(panel.id, intent)
	}

	const submission = getBreakerSchema(panel.breakerCount).safeParse({
		...Object.fromEntries(formData),
		isOccupied: formData.get('isOccupied') === 'on',
	})

	if (!submission.success) {
		const { fieldErrors, formErrors } = z.flattenError(submission.error)
		return data(
			{ status: 'error', fieldErrors, formErrors } satisfies FormResult,
			{ status: 400 },
		)
	}

	const input = submission.data
	if (input.intent === 'delete') {
		const { count } = await prisma.breaker.deleteMany({
			where: { id: input.breakerId, panelId: panel.id },
		})
		if (count === 0) return formError('Breaker not found', 404)
		return data({ status: 'success' } satisfies FormResult)
	}

	const existing =
		input.intent === 'update'
			? await prisma.breaker.findFirst({
					// Scope by panel so a breaker ID from another panel can't be changed
					where: { id: input.breakerId, panelId: panel.id },
					select: {
						id: true,
						type: true,
						position: true,
						positionEnd: true,
						_count: { select: { fixtures: true } },
					},
				})
			: null
	if (input.intent === 'update' && !existing) {
		return formError('Breaker not found', 404)
	}

	const position =
		input.intent === 'create' ? input.position : (existing?.position ?? 0)
	const twoPole = isTwoPole(input.type)
	const placement = {
		id: existing?.id,
		type: input.type,
		position,
		// A breaker that already spans two slots keeps its second slot, so
		// imported breakers aren't moved
		positionEnd: twoPole
			? existing && isTwoPole(existing.type) && existing.positionEnd != null
				? existing.positionEnd
				: secondPoleSlot(position)
			: null,
		subPosition: input.subPosition,
	}

	const others = await prisma.breaker.findMany({
		where: { panelId: panel.id },
		select: {
			id: true,
			type: true,
			position: true,
			positionEnd: true,
			subPosition: true,
		},
	})
	const placementError = checkPlacement({
		breaker: placement,
		others,
		breakerCount: panel.breakerCount,
	})
	if (placementError) return formError(placementError, 409)

	const feederError = await checkFeederForOwner({
		userId,
		panelId: panel.id,
		type: input.type,
		subpanelId: input.subpanelId,
		breakerId: existing?.id,
		fixtureCount: existing?._count.fixtures ?? 0,
	})
	if (feederError) return formError(feederError, 400)

	const fields = {
		label: input.label,
		amperage: input.amperage,
		isOccupied: input.isOccupied,
		type: input.type,
		poles: twoPole ? 2 : 1,
		positionEnd: placement.positionEnd,
		subPosition: placement.subPosition,
		subpanelId: input.subpanelId,
	}
	try {
		if (existing) {
			await prisma.breaker.update({ where: { id: existing.id }, data: fields })
		} else {
			await prisma.breaker.create({
				data: { ...fields, position, panelId: panel.id },
			})
		}
	} catch (error) {
		// Another request took the slot (or the subpanel) between check and write
		if (isUniqueConstraintError(error)) {
			return formError('That slot was just taken; refresh and try again', 409)
		}
		throw error
	}

	return data({ status: 'success' } satisfies FormResult)
}

async function updatePanel(panelId: string, formData: FormData) {
	const submission = PanelSchema.safeParse(Object.fromEntries(formData))
	if (!submission.success) {
		const { fieldErrors, formErrors } = z.flattenError(submission.error)
		return data(
			{ status: 'error', fieldErrors, formErrors } satisfies FormResult,
			{ status: 400 },
		)
	}
	// Shrinking the panel must not leave breakers outside it
	const breakers = await prisma.breaker.findMany({
		where: { panelId },
		select: {
			type: true,
			position: true,
			positionEnd: true,
			subPosition: true,
		},
	})
	const highestSlot = Math.max(0, ...breakers.flatMap(occupiedSlots))
	if (highestSlot > submission.data.breakerCount) {
		return data(
			{
				status: 'error',
				fieldErrors: {
					breakerCount: [
						`Slot ${highestSlot} has a breaker; choose at least ${highestSlot} slots`,
					],
				},
				formErrors: [],
			} satisfies FormResult,
			{ status: 400 },
		)
	}
	await prisma.panel.update({ where: { id: panelId }, data: submission.data })
	return data({ status: 'success' } satisfies FormResult)
}

async function updateShare(
	panelId: string,
	intent: 'enable-share' | 'regenerate-share' | 'disable-share',
) {
	if (intent === 'disable-share') {
		await prisma.panel.update({
			where: { id: panelId },
			data: { shareToken: null },
		})
	} else if (intent === 'regenerate-share') {
		// A new token makes every earlier link and printed QR code stop working
		await prisma.panel.update({
			where: { id: panelId },
			data: { shareToken: generateShareToken() },
		})
	} else {
		// Turning sharing on twice keeps the existing link
		await prisma.panel.updateMany({
			where: { id: panelId, shareToken: null },
			data: { shareToken: generateShareToken() },
		})
	}
	return data({ status: 'success' } satisfies FormResult)
}

async function deletePanel(panelId: string, userId: string, username: string) {
	const [breakerCount, fedBy] = await Promise.all([
		prisma.breaker.count({ where: { panelId } }),
		prisma.breaker.findUnique({
			where: { subpanelId: panelId },
			select: { id: true },
		}),
	])
	const error = checkPanelDelete({ breakerCount, fedByFeeder: !!fedBy })
	if (error) return formError(error, 409)
	await prisma.panel.deleteMany({ where: { id: panelId, ownerId: userId } })
	return redirect(`/users/${username}/panels`)
}

async function checkFeederForOwner({
	userId,
	panelId,
	type,
	subpanelId,
	breakerId,
	fixtureCount,
}: {
	userId: string
	panelId: string
	type: string
	subpanelId: string | null
	breakerId?: string
	fixtureCount: number
}) {
	if (type !== 'SUBPANEL_FEEDER' && !fixtureCount) {
		return checkFeeder({
			type,
			panelId,
			subpanelId,
			ownedPanelIds: new Set(),
			feeds: new Map(),
		})
	}
	const [ownedPanels, feeders] = await Promise.all([
		prisma.panel.findMany({ where: { ownerId: userId }, select: { id: true } }),
		prisma.breaker.findMany({
			where: { panel: { ownerId: userId }, subpanelId: { not: null } },
			select: { id: true, panelId: true, subpanelId: true },
		}),
	])
	const feeds = new Map<string, string>()
	for (const feeder of feeders) {
		if (feeder.subpanelId && feeder.id !== breakerId) {
			feeds.set(feeder.subpanelId, feeder.panelId)
		}
	}
	return checkFeeder({
		type,
		panelId,
		subpanelId,
		ownedPanelIds: new Set(ownedPanels.map((p) => p.id)),
		feeds,
		feederIdForSubpanel: feeders.find((f) => f.subpanelId === subpanelId)?.id,
		breakerId,
		fixtureCount,
	})
}

function isUniqueConstraintError(error: unknown) {
	return (
		typeof error === 'object' &&
		error !== null &&
		'code' in error &&
		error.code === 'P2002'
	)
}

function formError(message: string, status: number) {
	return data(
		{
			status: 'error',
			fieldErrors: {},
			formErrors: [message],
		} satisfies FormResult,
		{ status },
	)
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
					<div className="flex gap-2">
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
											· {breaker.amperage}A ·{' '}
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
					subpanelOptions={subpanelOptions}
					breakerHref={
						selection.slot.breaker
							? `${panelsPath}/${panel.id}/breakers/${selection.slot.breaker.id}`
							: undefined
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
