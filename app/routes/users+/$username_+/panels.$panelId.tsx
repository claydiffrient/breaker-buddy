import { useState } from 'react'
import { data, Link, useFetcher } from 'react-router'
import { z } from 'zod'
import { BreakerModal } from '#app/components/breaker-modal.tsx'
import {
	PanelLayout,
	type Breaker as BreakerData,
} from '#app/components/panel-layout.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import {
	checkFeeder,
	checkPlacement,
	isTwoPole,
	secondPoleSlot,
} from '#app/utils/breaker-rules.ts'
import { prisma } from '#app/utils/db.server.ts'
import {
	getBreakerSchema,
	type FormResult,
} from '#app/utils/panel-validation.ts'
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
				include: {
					fixtures: true,
				},
			},
		},
	})

	if (!panel) {
		throw new Response('Panel not found', { status: 404 })
	}

	return data({ panel, username: params.username })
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
	const { panel } = loaderData
	const fetcher = useFetcher<FormResult>()
	const [selection, setSelection] = useState<{
		position: number
		breaker?: BreakerData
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

	const handleBreakerClick = (position: number, breaker?: BreakerData) => {
		setSelection({ position, breaker, dataAtOpen: fetcher.data })
	}

	return (
		<div className="container pt-12">
			<div className="mb-8">
				<Link
					to={`/users/${loaderData.username}/panels`}
					className="text-muted-foreground hover:text-foreground mb-4 inline-flex items-center text-sm"
				>
					<Icon name="arrow-left" className="mr-2 size-4" />
					Back to Panels
				</Link>
				<h1 className="text-h1 mb-2">{panel.label}</h1>
				<p className="text-muted-foreground">
					Panel details and breaker management
				</p>
			</div>

			<div className="grid gap-8 lg:grid-cols-3">
				{/* Panel Information */}
				<div className="lg:col-span-1">
					<div className="rounded-lg border p-6">
						<h2 className="mb-4 text-lg font-semibold">Panel Information</h2>
						<div className="space-y-3">
							<div>
								<span className="text-sm font-medium">Orientation:</span>
								<p className="text-muted-foreground capitalize">
									{panel.orientation}
								</p>
							</div>
							<div>
								<span className="text-sm font-medium">Rows:</span>
								<p className="text-muted-foreground">{panel.rows}</p>
							</div>
							<div>
								<span className="text-sm font-medium">Breaker Count:</span>
								<p className="text-muted-foreground">{panel.breakerCount}</p>
							</div>
							<div>
								<span className="text-sm font-medium">Layout:</span>
								<p className="text-muted-foreground">{panel.layout}</p>
							</div>
							<div>
								<span className="text-sm font-medium">Panel Amperage:</span>
								<p className="text-muted-foreground">
									{panel.panelAmperage} amps
								</p>
							</div>
							<div>
								<span className="text-sm font-medium">
									Default Breaker Size:
								</span>
								<p className="text-muted-foreground">
									{panel.defaultBreakerSize} amps
								</p>
							</div>
						</div>
					</div>
				</div>

				{/* Panel Layout Visualization */}
				<div className="lg:col-span-2">
					<div className="rounded-lg border p-6">
						<h2 className="mb-4 text-lg font-semibold">Panel Layout</h2>
						<PanelLayout panel={panel} onBreakerClick={handleBreakerClick} />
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
							{[...panel.breakers]
								.sort((a, b) => a.position - b.position)
								.map((breaker) => (
									<li key={breaker.id}>
										<button
											type="button"
											onClick={() =>
												handleBreakerClick(breaker.position, breaker)
											}
											className="hover:border-primary/50 focus-visible:ring-primary w-full rounded border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
										>
											<p className="font-medium">
												Slot {breaker.position}
												{breaker.label ? ` · ${breaker.label}` : ''}
											</p>
											<p className="text-muted-foreground text-sm">
												{breaker.amperage}A ·{' '}
												{breaker.isOccupied ? 'Occupied' : 'Not occupied'} ·{' '}
												{breaker.fixtures.length} fixture
												{breaker.fixtures.length !== 1 ? 's' : ''}
											</p>
										</button>
									</li>
								))}
						</ul>
					)}
				</div>
			</div>

			{selection ? (
				<BreakerModal
					// Remount per slot so form defaults match the selected breaker
					key={`${selection.position}-${selection.breaker?.id ?? 'new'}`}
					open={modalOpen}
					onOpenChange={(open) => {
						if (!open) setSelection(null)
					}}
					fetcher={fetcher}
					result={result?.status === 'error' ? result : undefined}
					position={selection.position}
					breaker={selection.breaker}
					defaultBreakerSize={panel.defaultBreakerSize}
				/>
			) : null}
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
