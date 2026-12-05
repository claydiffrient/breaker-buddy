import { type Route } from './+types/notes.index.ts'
import { type Route as NotesRoute } from './+types/notes.ts'

export default function NotesIndexRoute() {
	return (
		<div className="container pt-12">
			<p className="text-body-md">Select a note</p>
		</div>
	)
}

export const meta: Route.MetaFunction = ({ params, matches }) => {
	const notesMatch = matches.find(
		(m) => m?.id === 'routes/users+/$username_+/notes',
	) as { loaderData: NotesRoute.ComponentProps['loaderData'] } | undefined

	const displayName = notesMatch?.loaderData?.owner.name ?? params.username
	const noteCount = notesMatch?.loaderData?.owner.notes.length ?? 0
	const notesText = noteCount === 1 ? 'note' : 'notes'
	return [
		{ title: `${displayName}'s Notes | Breaker Buddy` },
		{
			name: 'description',
			content: `Checkout ${displayName}'s ${noteCount} ${notesText} on Breaker Buddy`,
		},
	]
}
