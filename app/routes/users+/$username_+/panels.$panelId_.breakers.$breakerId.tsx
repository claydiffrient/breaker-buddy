import { data, Link } from 'react-router'
import { z } from 'zod'
import {
	DeleteFixtureDialog,
	FixtureFormDialog,
} from '#app/components/fixture-dialogs.tsx'
import { Button } from '#app/components/ui/button.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import {
	BREAKER_TYPE_LABELS,
	breakerProtection,
	breakerSlotName,
	isBreakerType,
} from '#app/utils/breaker-rules.ts'
import { prisma } from '#app/utils/db.server.ts'
import {
	FixtureActionSchema,
	type FormResult,
} from '#app/utils/panel-validation.ts'
import {
	createFixture,
	deleteFixture,
	failureData,
	updateFixture,
} from '#app/utils/panels.server.ts'
import { type Route } from './+types/panels.$panelId_.breakers.$breakerId.ts'

async function requireBreaker(
	request: Request,
	params: Route.LoaderArgs['params'],
) {
	const userId = await requireUserId(request)
	const breaker = await prisma.breaker.findFirst({
		where: {
			id: params.breakerId,
			panelId: params.panelId,
			panel: { ownerId: userId },
		},
		include: {
			panel: { select: { id: true, label: true } },
			subpanel: { select: { id: true, label: true } },
			fixtures: {
				orderBy: { name: 'asc' },
				select: {
					id: true,
					name: true,
					room: { select: { id: true, name: true } },
				},
			},
		},
	})
	if (!breaker) throw new Response('Breaker not found', { status: 404 })
	return { userId, breaker }
}

export async function loader({ request, params }: Route.LoaderArgs) {
	const { userId, breaker } = await requireBreaker(request, params)

	// Every breaker a fixture could move to: the user's, except feeders
	const breakerOptions = (
		await prisma.breaker.findMany({
			where: { panel: { ownerId: userId }, type: { not: 'SUBPANEL_FEEDER' } },
			orderBy: [
				{ panel: { label: 'asc' } },
				{ position: 'asc' },
				{ subPosition: 'asc' },
			],
			select: {
				id: true,
				label: true,
				position: true,
				positionEnd: true,
				subPosition: true,
				panel: { select: { label: true } },
			},
		})
	).map((b) => ({
		id: b.id,
		label: `${b.panel.label} · ${breakerSlotName(b)}${b.label ? ` · ${b.label}` : ''}`,
	}))

	const rooms = await prisma.room.findMany({
		where: { ownerId: userId },
		orderBy: { name: 'asc' },
		select: { name: true },
	})

	return data({
		breaker,
		breakerOptions,
		roomNames: rooms.map((room) => room.name),
		username: params.username,
	})
}

export async function action({ request, params }: Route.ActionArgs) {
	const { userId, breaker } = await requireBreaker(request, params)
	const formData = await request.formData()

	const submission = FixtureActionSchema.safeParse(Object.fromEntries(formData))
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
			? await createFixture(userId, {
					breakerId: breaker.id,
					name: input.name,
					room: input.room,
				})
			: input.intent === 'update-fixture'
				? await updateFixture(userId, {
						fixtureId: input.fixtureId,
						name: input.name,
						room: input.room,
						breakerId: input.breakerId,
						// Only fixtures on this page's breaker
						onBreakerId: breaker.id,
					})
				: await deleteFixture(userId, {
						fixtureId: input.fixtureId,
						onBreakerId: breaker.id,
					})
	return result.ok
		? data({ status: 'success' } satisfies FormResult)
		: failureData(result)
}

export default function BreakerRoute({ loaderData }: Route.ComponentProps) {
	const { breaker, breakerOptions, roomNames, username } = loaderData
	const panelPath = `/users/${username}/panels/${breaker.panel.id}`
	const isFeeder = breaker.type === 'SUBPANEL_FEEDER'
	const protection = breakerProtection(breaker)

	return (
		<div className="container pt-8 pb-12 sm:pt-12">
			<Link
				to={panelPath}
				className="text-muted-foreground hover:text-foreground mb-4 inline-flex items-center text-sm"
			>
				<Icon name="arrow-left" className="mr-2 size-4" />
				Back to {breaker.panel.label}
			</Link>

			<div className="mb-8">
				<h1 className="text-h2 sm:text-h1 mb-1">
					{breakerSlotName(breaker)}
					{breaker.label ? ` · ${breaker.label}` : ''}
				</h1>
				<p className="text-muted-foreground">
					{breaker.amperage}A{' '}
					{isBreakerType(breaker.type)
						? BREAKER_TYPE_LABELS[breaker.type].toLowerCase()
						: breaker.type}{' '}
					in {breaker.panel.label}
				</p>
				{protection ? (
					<p className="text-muted-foreground">Protection: {protection.long}</p>
				) : null}
			</div>

			{isFeeder ? (
				<div className="rounded-lg border p-6">
					<p className="mb-2">
						This breaker feeds{' '}
						{breaker.subpanel ? (
							<Link
								to={`/users/${username}/panels/${breaker.subpanel.id}`}
								className="font-medium underline"
							>
								{breaker.subpanel.label}
							</Link>
						) : (
							'a subpanel'
						)}
						.
					</p>
					<p className="text-muted-foreground text-sm">
						Fixtures go on the subpanel’s breakers, not on its feeder.
					</p>
				</div>
			) : (
				<section className="rounded-lg border p-6">
					<div className="mb-4 flex items-center justify-between gap-4">
						<h2 className="text-lg font-semibold">Fixtures</h2>
						<FixtureFormDialog
							breakerId={breaker.id}
							breakerOptions={breakerOptions}
							roomNames={roomNames}
							trigger={
								<Button size="sm">
									<Icon name="plus">Add Fixture</Icon>
								</Button>
							}
						/>
					</div>
					{breaker.fixtures.length === 0 ? (
						<p className="text-muted-foreground py-8 text-center">
							No fixtures on this breaker yet.
						</p>
					) : (
						<ul className="divide-y">
							{breaker.fixtures.map((fixture) => (
								<li
									key={fixture.id}
									className="flex items-center justify-between gap-4 py-3"
								>
									<span>
										<span className="font-medium">{fixture.name}</span>
										{fixture.room ? (
											<Link
												to={`/users/${username}/rooms/${fixture.room.id}`}
												className="text-muted-foreground block text-sm hover:underline"
											>
												{fixture.room.name}
											</Link>
										) : null}
									</span>
									<div className="flex gap-2">
										<FixtureFormDialog
											fixture={fixture}
											breakerId={breaker.id}
											breakerOptions={breakerOptions}
											roomNames={roomNames}
											trigger={
												<Button variant="outline" size="sm">
													<Icon name="pencil-1">
														<span className="sr-only">Edit {fixture.name}</span>
													</Icon>
												</Button>
											}
										/>
										<DeleteFixtureDialog
											fixture={fixture}
											trigger={
												<Button variant="outline" size="sm">
													<Icon name="trash">
														<span className="sr-only">
															Delete {fixture.name}
														</span>
													</Icon>
												</Button>
											}
										/>
									</div>
								</li>
							))}
						</ul>
					)}
				</section>
			)}
		</div>
	)
}

export const meta: Route.MetaFunction = ({ loaderData }) => {
	const breaker = loaderData?.breaker
	return [
		{
			title: breaker
				? `${breakerSlotName(breaker)} · ${breaker.panel.label} | Breaker Buddy`
				: 'Breaker | Breaker Buddy',
		},
	]
}
