import { data, Link, redirect } from 'react-router'
import { z } from 'zod'
import { PanelFormModal } from '#app/components/panel-form-modal.tsx'
import { Button } from '#app/components/ui/button.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { PanelSchema, type FormResult } from '#app/utils/panel-validation.ts'
import { type Route } from './+types/panels.index.ts'

export async function loader({ request, params }: Route.LoaderArgs) {
	const userId = await requireUserId(request)

	// Verify the user exists and matches the username in the URL
	const user = await prisma.user.findFirst({
		where: {
			id: userId,
			username: params.username,
		},
		select: { id: true, username: true },
	})

	if (!user) {
		throw new Response('User not found', { status: 404 })
	}

	const panels = await prisma.panel.findMany({
		where: { ownerId: userId },
		orderBy: { updatedAt: 'desc' },
		select: {
			id: true,
			label: true,
			location: true,
			orientation: true,
			rows: true,
			breakerCount: true,
			layout: true,
			panelAmperage: true,
			defaultBreakerSize: true,
			createdAt: true,
			updatedAt: true,
			_count: { select: { breakers: true } },
			fedBy: { select: { panel: { select: { label: true } } } },
		},
	})

	return data({ panels, username: params.username })
}

export async function action({ request, params }: Route.ActionArgs) {
	const userId = await requireUserId(request)
	const formData = await request.formData()

	const submission = PanelSchema.safeParse(Object.fromEntries(formData))
	if (!submission.success) {
		const { fieldErrors, formErrors } = z.flattenError(submission.error)
		return data(
			{ status: 'error', fieldErrors, formErrors } satisfies FormResult,
			{ status: 400 },
		)
	}

	const panel = await prisma.panel.create({
		data: { ...submission.data, ownerId: userId },
		select: { id: true },
	})

	return redirect(`/users/${params.username}/panels/${panel.id}`)
}

export default function PanelsIndexRoute({ loaderData }: Route.ComponentProps) {
	return (
		<div className="container pt-12">
			<div className="mb-8 flex items-center justify-between">
				<h1 className="text-h1">Panels</h1>
				<PanelFormModal
					trigger={
						<Button>
							<Icon name="plus" className="mr-2">
								Add Panel
							</Icon>
						</Button>
					}
				/>
			</div>

			{loaderData.panels.length === 0 ? (
				<div className="py-12 text-center">
					<p className="text-muted-foreground mb-4 text-lg">
						No panels created yet
					</p>
					<p className="text-muted-foreground">
						Create your first panel to get started
					</p>
				</div>
			) : (
				<div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
					{loaderData.panels.map((panel) => (
						<Link
							key={panel.id}
							to={`/users/${loaderData.username}/panels/${panel.id}`}
							className="hover:border-primary/50 focus:ring-primary block cursor-pointer rounded-lg border p-6 transition-all hover:shadow-md focus:ring-2 focus:ring-offset-2 focus:outline-none"
						>
							<h3 className="text-lg font-semibold">{panel.label}</h3>
							{panel.location ? (
								<p className="text-muted-foreground mb-2 text-sm">
									{panel.location}
								</p>
							) : null}
							<div className="text-muted-foreground mt-2 space-y-1 text-sm">
								<p>
									{panel._count.breakers} breaker
									{panel._count.breakers === 1 ? '' : 's'} in{' '}
									{panel.breakerCount} slots
								</p>
								<p>{panel.panelAmperage} amps</p>
								{panel.fedBy ? <p>Fed from {panel.fedBy.panel.label}</p> : null}
							</div>
							<div className="text-primary mt-3 text-xs font-medium">
								Click to manage breakers →
							</div>
						</Link>
					))}
				</div>
			)}
		</div>
	)
}

export const meta: Route.MetaFunction = ({ params }) => {
	return [
		{ title: `${params.username}'s Panels | Breaker Buddy` },
		{
			name: 'description',
			content: `Manage electrical panels for ${params.username}`,
		},
	]
}
