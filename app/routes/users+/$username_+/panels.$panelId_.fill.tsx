import { data, isRouteErrorResponse, Link } from 'react-router'
import { QuickFillForm } from '#app/components/quick-fill-form.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { type FormResult } from '#app/utils/panel-validation.ts'
import { failureData, fillPanel } from '#app/utils/panels.server.ts'
import { redirectWithToast } from '#app/utils/toast.server.ts'
import { type Route } from './+types/panels.$panelId_.fill.ts'

/** Types in a whole panel at once, one line per slot. */
export async function loader({ request, params }: Route.LoaderArgs) {
	const userId = await requireUserId(request)
	const panel = await prisma.panel.findFirst({
		where: { id: params.panelId, ownerId: userId },
		select: {
			id: true,
			label: true,
			breakerCount: true,
			layout: true,
			defaultBreakerSize: true,
			breakers: {
				orderBy: [{ position: 'asc' }, { subPosition: 'asc' }],
				select: {
					id: true,
					position: true,
					positionEnd: true,
					subPosition: true,
					type: true,
					label: true,
					amperage: true,
					gfci: true,
					afci: true,
					subpanel: { select: { label: true } },
				},
			},
		},
	})
	if (!panel) throw new Response('Panel not found', { status: 404 })
	return data({
		panel,
		panelPath: `/users/${params.username}/panels/${panel.id}`,
	})
}

export async function action({ request, params }: Route.ActionArgs) {
	const userId = await requireUserId(request)
	const result = await fillPanel(
		userId,
		params.panelId,
		await request.json().catch(() => null),
	)
	if (!result.ok) return failureData(result)

	const { added, changed } = result.value
	const total = added + changed
	return redirectWithToast(
		`/users/${params.username}/panels/${params.panelId}`,
		{
			type: 'success',
			description: `${total} breaker${total === 1 ? '' : 's'} saved`,
		},
	)
}

/**
 * Keeps the page, and everything typed into it, when the server can't be
 * reached. Otherwise the error page would replace it.
 */
export async function clientAction({ serverAction }: Route.ClientActionArgs) {
	try {
		return await serverAction()
	} catch (error) {
		const expected =
			error instanceof Response ||
			(isRouteErrorResponse(error) && error.status < 500)
		if (expected) throw error
		return data(
			{
				status: 'error',
				fieldErrors: {},
				formErrors: [
					'Couldn’t save. Check your connection and try again; what you typed is still here.',
				],
			} satisfies FormResult,
			// An error status also stops the router reloading the page's data,
			// which would fail the same way
			{ status: 503 },
		)
	}
}

export default function PanelFillRoute({ loaderData }: Route.ComponentProps) {
	const { panel, panelPath } = loaderData
	return (
		<div className="px-4 pt-6 pb-12 sm:px-8">
			<div className="mx-auto max-w-3xl xl:max-w-6xl">
				<Link
					to={panelPath}
					className="text-muted-foreground hover:text-foreground mb-4 inline-flex items-center text-sm"
				>
					<Icon name="arrow-left" className="mr-2 size-4" />
					Back to {panel.label}
				</Link>
				<h1 className="text-3xl font-bold tracking-tight wrap-anywhere">
					Quick fill: {panel.label}
				</h1>
				<p className="text-muted-foreground mt-1 max-w-prose text-sm">
					Type what each breaker is for and skip the empty slots. Breakers are{' '}
					{panel.defaultBreakerSize}A unless you enter another size. Label one
					“Spare” to mark it not in use.
				</p>
				<p className="text-muted-foreground mt-2 mb-5 text-sm pointer-coarse:hidden">
					<Key>Enter</Key> next slot · <Key>Tab</Key> size, type and protection
					· <Key>↑</Key> <Key>↓</Key> move between slots · <Key>Ctrl</Key> or{' '}
					<Key>⌘</Key> + <Key>Enter</Key> save
				</p>
				<QuickFillForm key={panel.id} panel={panel} />
			</div>
		</div>
	)
}

function Key({ children }: { children: React.ReactNode }) {
	return (
		<kbd className="bg-card text-foreground rounded-sm border px-1.5 py-0.5 font-sans text-xs">
			{children}
		</kbd>
	)
}

export const meta: Route.MetaFunction = ({ loaderData }) => [
	{
		title: loaderData
			? `Quick fill · ${loaderData.panel.label} | Breaker Buddy`
			: 'Quick fill | Breaker Buddy',
	},
]
