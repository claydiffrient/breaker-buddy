import { useState } from 'react'
import { data, redirect, Link } from 'react-router'
import { z } from 'zod'
import { BreakerModal } from '#app/components/breaker-modal.tsx'
import { PanelLayout } from '#app/components/panel-layout.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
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

const BreakerSchema = z.object({
	position: z.coerce.number().min(1),
	label: z.string().optional(),
	amperage: z.coerce.number().min(15).max(100),
	isOccupied: z.boolean().optional().default(false),
	intent: z.enum(['create', 'update', 'delete']),
	breakerId: z.string().optional(),
})

export async function action({ request, params }: Route.ActionArgs) {
	const userId = await requireUserId(request)
	const formData = await request.formData()

	// Verify panel ownership
	const panel = await prisma.panel.findFirst({
		where: {
			id: params.panelId,
			ownerId: userId,
		},
	})

	if (!panel) {
		throw new Response('Panel not found', { status: 404 })
	}

	const submission = BreakerSchema.safeParse({
		position: formData.get('position'),
		label: formData.get('label') || undefined,
		amperage: formData.get('amperage'),
		isOccupied: formData.get('isOccupied') === 'on',
		intent: formData.get('intent'),
		breakerId: formData.get('breakerId') || undefined,
	})

	if (!submission.success) {
		return data({ error: 'Invalid form data' }, { status: 400 })
	}

	const { position, label, amperage, isOccupied, intent, breakerId } =
		submission.data

	try {
		switch (intent) {
			case 'create': {
				await prisma.breaker.create({
					data: {
						position,
						label: label || null,
						amperage,
						isOccupied,
						panelId: params.panelId,
					},
				})
				break
			}
			case 'update': {
				if (!breakerId) {
					return data(
						{ error: 'Breaker ID required for update' },
						{ status: 400 },
					)
				}
				await prisma.breaker.update({
					where: { id: breakerId },
					data: {
						label: label || null,
						amperage,
						isOccupied,
					},
				})
				break
			}
			case 'delete': {
				if (!breakerId) {
					return data(
						{ error: 'Breaker ID required for delete' },
						{ status: 400 },
					)
				}
				await prisma.breaker.delete({
					where: { id: breakerId },
				})
				break
			}
		}
	} catch (error) {
		console.error('Breaker operation failed:', error)
		return data({ error: 'Operation failed' }, { status: 500 })
	}

	return redirect(`/users/${params.username}/panels/${params.panelId}`)
}

export default function PanelDetailRoute({ loaderData }: Route.ComponentProps) {
	const { panel } = loaderData
	const [modalOpen, setModalOpen] = useState(false)
	const [selectedPosition, setSelectedPosition] = useState<number>(1)
	const [selectedBreaker, setSelectedBreaker] = useState<any>(undefined)

	const handleBreakerClick = (position: number, breaker?: any) => {
		setSelectedPosition(position)
		setSelectedBreaker(breaker)
		setModalOpen(true)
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
								Breaker management will be available in a future update
							</p>
						</div>
					) : (
						<div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
							{panel.breakers.map((breaker) => (
								<div key={breaker.id} className="rounded border p-4">
									<p className="font-medium">Breaker {breaker.id}</p>
									<p className="text-muted-foreground text-sm">
										{breaker.fixtures.length} fixture
										{breaker.fixtures.length !== 1 ? 's' : ''}
									</p>
								</div>
							))}
						</div>
					)}
				</div>
			</div>

			<BreakerModal
				open={modalOpen}
				onOpenChange={setModalOpen}
				position={selectedPosition}
				breaker={selectedBreaker}
				defaultBreakerSize={panel.defaultBreakerSize}
			/>
		</div>
	)
}

export const meta: Route.MetaFunction = ({ data, params }) => {
	const panel = data?.panel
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
