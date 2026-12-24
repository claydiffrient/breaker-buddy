import { data, Link, redirect } from 'react-router'
import { MobileTabBar } from '#app/components/mobile-tab-bar.tsx'
import { RoomFormDialog } from '#app/components/room-dialogs.tsx'
import { Button } from '#app/components/ui/button.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import {
	createRoom,
	failureData,
	ownFixtures,
} from '#app/utils/panels.server.ts'
import { type Route } from './+types/rooms.index.ts'

async function requireOwner(
	request: Request,
	params: Route.LoaderArgs['params'],
) {
	const userId = await requireUserId(request)
	const user = await prisma.user.findFirst({
		where: { id: userId, username: params.username },
		select: { id: true },
	})
	if (!user) throw new Response('User not found', { status: 404 })
	return userId
}

export async function loader({ request, params }: Route.LoaderArgs) {
	const userId = await requireOwner(request, params)
	const [rooms, unassignedCount] = await Promise.all([
		prisma.room.findMany({
			where: { ownerId: userId },
			orderBy: { name: 'asc' },
			select: {
				id: true,
				name: true,
				fixtures: { select: { breakerId: true } },
			},
		}),
		prisma.fixture.count({
			where: { roomId: null, ...ownFixtures(userId) },
		}),
	])
	return data({
		rooms: rooms.map((room) => ({
			id: room.id,
			name: room.name,
			fixtureCount: room.fixtures.length,
			breakerCount: new Set(room.fixtures.flatMap((f) => f.breakerId ?? []))
				.size,
		})),
		unassignedCount,
		username: params.username,
	})
}

export async function action({ request, params }: Route.ActionArgs) {
	const userId = await requireOwner(request, params)
	const formData = await request.formData()
	if (formData.get('intent') !== 'create-room') {
		throw new Response('Invalid intent', { status: 400 })
	}
	const result = await createRoom(userId, { name: formData.get('name') })
	if (!result.ok) return failureData(result)
	return redirect(`/users/${params.username}/rooms/${result.value.id}`)
}

export default function RoomsRoute({ loaderData }: Route.ComponentProps) {
	const { rooms, unassignedCount, username } = loaderData
	return (
		<div className="container pt-8 sm:pt-12">
			<div className="mb-6 flex items-center justify-between gap-4">
				<h1 className="text-h2 sm:text-h1">Rooms</h1>
				<RoomFormDialog
					trigger={
						<Button size="sm">
							<Icon name="plus">Add Room</Icon>
						</Button>
					}
				/>
			</div>
			{rooms.length === 0 ? (
				<p className="text-muted-foreground py-12 text-center">
					No rooms yet. Add one, then choose its fixtures to see every breaker
					that serves it.
				</p>
			) : (
				<ul className="divide-y rounded-lg border">
					{rooms.map((room) => (
						<li key={room.id}>
							<Link
								to={`/users/${username}/rooms/${room.id}`}
								className="hover:bg-muted/50 flex items-center justify-between gap-4 px-4 py-3"
							>
								<span>
									<span className="font-medium">{room.name}</span>
									<span className="text-muted-foreground block text-sm">
										{room.fixtureCount === 0
											? 'No fixtures yet'
											: `${count(room.breakerCount, 'breaker')} · ${count(room.fixtureCount, 'fixture')}`}
									</span>
								</span>
								<span aria-hidden className="text-muted-foreground">
									→
								</span>
							</Link>
						</li>
					))}
				</ul>
			)}
			{unassignedCount > 0 ? (
				<p className="text-muted-foreground mt-4 text-sm">
					{count(unassignedCount, 'fixture')} without a room.
					{rooms.length > 0 ? ' Open a room to add them.' : ''}
				</p>
			) : null}
			<MobileTabBar username={username} />
		</div>
	)
}

function count(n: number, noun: string) {
	return `${n} ${noun}${n === 1 ? '' : 's'}`
}

export const meta: Route.MetaFunction = ({ params }) => {
	return [
		{ title: `${params.username}'s Rooms | Breaker Buddy` },
		{
			name: 'description',
			content: `Rooms and the breakers that serve them for ${params.username}`,
		},
	]
}
