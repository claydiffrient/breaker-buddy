import { data, Link, redirect, useFetcher } from 'react-router'
import { z } from 'zod'
import { ErrorList } from '#app/components/forms.tsx'
import { MobileTabBar } from '#app/components/mobile-tab-bar.tsx'
import {
	DeleteRoomDialog,
	RoomFormDialog,
} from '#app/components/room-dialogs.tsx'
import { Button } from '#app/components/ui/button.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { StatusButton } from '#app/components/ui/status-button.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import { breakerSlotName } from '#app/utils/breaker-rules.ts'
import { prisma } from '#app/utils/db.server.ts'
import {
	type FormResult,
	RoomActionSchema,
} from '#app/utils/panel-validation.ts'
import {
	assignFixturesToRoom,
	deleteRoom,
	failureData,
	ownFixtures,
	renameRoom,
} from '#app/utils/panels.server.ts'
import { type Route } from './+types/rooms.$roomId.ts'

async function requireRoom(
	request: Request,
	params: Route.LoaderArgs['params'],
) {
	const userId = await requireUserId(request)
	const room = await prisma.room.findFirst({
		where: {
			id: params.roomId,
			ownerId: userId,
			owner: { username: params.username },
		},
		select: { id: true, name: true },
	})
	if (!room) throw new Response('Room not found', { status: 404 })
	return { userId, room }
}

export async function loader({ request, params }: Route.LoaderArgs) {
	const { userId, room } = await requireRoom(request, params)
	const [panels, unassigned, unmapped] = await Promise.all([
		prisma.panel.findMany({
			where: {
				ownerId: userId,
				breakers: { some: { fixtures: { some: { roomId: room.id } } } },
			},
			orderBy: { label: 'asc' },
			select: {
				id: true,
				label: true,
				location: true,
				breakers: {
					where: { fixtures: { some: { roomId: room.id } } },
					orderBy: [{ position: 'asc' }, { subPosition: 'asc' }],
					select: {
						id: true,
						label: true,
						amperage: true,
						position: true,
						positionEnd: true,
						subPosition: true,
						fixtures: {
							where: { roomId: room.id },
							orderBy: { name: 'asc' },
							select: { id: true, name: true },
						},
					},
				},
			},
		}),
		prisma.fixture.findMany({
			where: { roomId: null, ...ownFixtures(userId) },
			orderBy: { name: 'asc' },
			select: {
				id: true,
				name: true,
				breaker: {
					select: {
						label: true,
						position: true,
						positionEnd: true,
						subPosition: true,
						panel: { select: { label: true } },
					},
				},
			},
		}),
		prisma.fixture.findMany({
			where: { roomId: room.id, breakerId: null },
			orderBy: { name: 'asc' },
			select: { id: true, name: true },
		}),
	])
	return data({ room, panels, unassigned, unmapped, username: params.username })
}

export async function action({ request, params }: Route.ActionArgs) {
	const { userId, room } = await requireRoom(request, params)
	const formData = await request.formData()
	const submission = RoomActionSchema.safeParse({
		...Object.fromEntries(formData),
		fixtureIds: formData.getAll('fixtureIds'),
	})
	if (!submission.success) {
		const { fieldErrors, formErrors } = z.flattenError(submission.error)
		return data(
			{ status: 'error', fieldErrors, formErrors } satisfies FormResult,
			{ status: 400 },
		)
	}
	const input = submission.data

	if (input.intent === 'delete-room') {
		const result = await deleteRoom(userId, room.id)
		return result.ok
			? redirect(`/users/${params.username}/rooms`)
			: failureData(result)
	}
	const result =
		input.intent === 'rename-room'
			? await renameRoom(userId, { roomId: room.id, name: input.name })
			: await assignFixturesToRoom(userId, {
					roomId: room.id,
					fixtureIds: input.fixtureIds,
				})
	return result.ok
		? data({ status: 'success' } satisfies FormResult)
		: failureData(result)
}

export default function RoomRoute({ loaderData }: Route.ComponentProps) {
	const { room, panels, unassigned, unmapped, username } = loaderData

	return (
		<div className="container pt-8 pb-12 sm:pt-12">
			<Link
				to={`/users/${username}/rooms`}
				className="text-muted-foreground hover:text-foreground mb-4 inline-flex items-center text-sm"
			>
				<Icon name="arrow-left" className="mr-2 size-4" />
				Back to rooms
			</Link>

			<div className="mb-6 flex flex-wrap items-center justify-between gap-4">
				<h1 className="text-h2 sm:text-h1">{room.name}</h1>
				<div className="flex gap-2">
					<RoomFormDialog
						room={room}
						trigger={
							<Button variant="outline" size="sm">
								<Icon name="pencil-1">Rename</Icon>
							</Button>
						}
					/>
					<DeleteRoomDialog
						room={room}
						trigger={
							<Button variant="outline" size="sm">
								<Icon name="trash">Delete</Icon>
							</Button>
						}
					/>
				</div>
			</div>

			{panels.length === 0 ? (
				<p className="text-muted-foreground py-8 text-center">
					No breakers serve this room yet.{' '}
					{unassigned.length > 0
						? 'Choose its fixtures below.'
						: 'Set this room on a fixture to see its breaker here.'}
				</p>
			) : (
				<div className="space-y-8">
					{panels.map((panel) => (
						<section key={panel.id} aria-labelledby={`panel-${panel.id}`}>
							<h2
								id={`panel-${panel.id}`}
								className="mb-2 text-lg font-semibold"
							>
								<Link
									to={`/users/${username}/panels/${panel.id}`}
									className="hover:underline"
								>
									{panel.label}
								</Link>
								{panel.location ? (
									<span className="text-muted-foreground text-sm font-normal">
										{' '}
										{panel.location}
									</span>
								) : null}
							</h2>
							<ul className="divide-y rounded-lg border">
								{panel.breakers.map((breaker) => (
									<li key={breaker.id}>
										<Link
											to={`/users/${username}/panels/${panel.id}/breakers/${breaker.id}`}
											className="hover:bg-muted/50 flex items-center justify-between gap-4 px-4 py-3"
										>
											<span>
												<span className="font-medium">
													{breakerSlotName(breaker)}
													{breaker.label ? ` · ${breaker.label}` : ''}
												</span>
												<span className="text-muted-foreground block text-sm">
													{breaker.amperage}A ·{' '}
													{breaker.fixtures.map((f) => f.name).join(', ')}
												</span>
											</span>
											<span aria-hidden className="text-muted-foreground">
												→
											</span>
										</Link>
									</li>
								))}
							</ul>
						</section>
					))}
				</div>
			)}

			{unmapped.length > 0 ? (
				<section aria-labelledby="unmapped-heading" className="mt-8">
					<h2 id="unmapped-heading" className="mb-2 text-lg font-semibold">
						Breaker not known yet
					</h2>
					<ul className="divide-y rounded-lg border">
						{unmapped.map((fixture) => (
							<li key={fixture.id} className="px-4 py-3 font-medium">
								{fixture.name}
							</li>
						))}
					</ul>
				</section>
			) : null}

			{unassigned.length > 0 ? (
				<AssignFixtures key={room.id} fixtures={unassigned} />
			) : null}
			<MobileTabBar username={username} />
		</div>
	)
}

/** Every fixture without a room yet, to put in this one in one go. */
function AssignFixtures({
	fixtures,
}: {
	fixtures: Route.ComponentProps['loaderData']['unassigned']
}) {
	const fetcher = useFetcher<FormResult>()
	const errors = fetcher.data?.status === 'error' ? fetcher.data : undefined
	return (
		<section aria-labelledby="unassigned-heading" className="mt-10">
			<h2 id="unassigned-heading" className="mb-2 text-lg font-semibold">
				Fixtures without a room
			</h2>
			<fetcher.Form method="post">
				<ul className="mb-4 divide-y rounded-lg border">
					{fixtures.map((fixture) => (
						<li key={fixture.id}>
							<label className="hover:bg-muted/50 flex cursor-pointer items-center gap-3 px-4 py-3">
								<input
									type="checkbox"
									name="fixtureIds"
									value={fixture.id}
									className="accent-primary size-5 shrink-0"
								/>
								<span>
									<span className="font-medium">{fixture.name}</span>
									<span className="text-muted-foreground block text-sm">
										{fixture.breaker
											? [
													fixture.breaker.panel.label,
													breakerSlotName(fixture.breaker),
													fixture.breaker.label,
												]
													.filter(Boolean)
													.join(' · ')
											: 'Breaker not known yet'}
									</span>
								</span>
							</label>
						</li>
					))}
				</ul>
				<ErrorList
					errors={[
						...(errors?.fieldErrors.fixtureIds ?? []),
						...(errors?.formErrors ?? []),
					]}
				/>
				<StatusButton
					type="submit"
					name="intent"
					value="assign-fixtures"
					status={fetcher.state === 'idle' ? 'idle' : 'pending'}
					disabled={fetcher.state !== 'idle'}
				>
					Add to this room
				</StatusButton>
			</fetcher.Form>
		</section>
	)
}

export const meta: Route.MetaFunction = ({ loaderData }) => [
	{
		title: loaderData
			? `${loaderData.room.name} | Breaker Buddy`
			: 'Room | Breaker Buddy',
	},
]
