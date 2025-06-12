import { type Route } from './+types/panels.ts'

export default function PanelsRoute() {
	return (
		<div className="container pt-12">
			<h1 className="text-h1">Panels</h1>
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
