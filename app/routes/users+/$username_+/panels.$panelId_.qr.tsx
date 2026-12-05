import { data, Link, redirect } from 'react-router'
import { QrCode } from '#app/components/qr-code.tsx'
import { Button } from '#app/components/ui/button.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import { prisma } from '#app/utils/db.server.ts'
import { getShareUrl } from '#app/utils/share.server.ts'
import { type Route } from './+types/panels.$panelId_.qr.ts'

/** A printable label with the QR code for a shared panel's public page. */
export async function loader({ request, params }: Route.LoaderArgs) {
	const userId = await requireUserId(request)
	const panel = await prisma.panel.findFirst({
		where: { id: params.panelId, ownerId: userId },
		select: { id: true, label: true, location: true, shareToken: true },
	})
	if (!panel) throw new Response('Panel not found', { status: 404 })
	const panelPath = `/users/${params.username}/panels/${panel.id}`
	if (!panel.shareToken) throw redirect(panelPath)

	return data({
		panel: { label: panel.label, location: panel.location },
		panelPath,
		shareUrl: getShareUrl(request, panel.shareToken),
	})
}

export default function PanelQrRoute({ loaderData }: Route.ComponentProps) {
	const { panel, panelPath, shareUrl } = loaderData
	return (
		<div className="container pt-8 pb-12 print:p-0">
			<div className="mb-6 flex flex-wrap items-center justify-between gap-4 print:hidden">
				<Link
					to={panelPath}
					className="text-muted-foreground hover:text-foreground inline-flex items-center text-sm"
				>
					<Icon name="arrow-left" className="mr-2 size-4" />
					Back to {panel.label}
				</Link>
				<Button type="button" onClick={() => window.print()}>
					Print
				</Button>
			</div>

			{/* Sized for a 4 × 6 in label; always black on white for printing */}
			<div className="mx-auto flex w-[4in] max-w-full flex-col items-center gap-3 rounded-lg border bg-white p-6 text-center text-black print:border-black">
				<p className="text-xl font-bold">{panel.label}</p>
				{panel.location ? <p className="text-sm">{panel.location}</p> : null}
				<QrCode
					value={shareUrl}
					title={`QR code for ${panel.label}`}
					className="w-full max-w-[3in]"
				/>
				<p className="font-semibold">Scan to see what each breaker controls</p>
				<p className="text-xs break-all">{shareUrl}</p>
			</div>
		</div>
	)
}

export const meta: Route.MetaFunction = ({ loaderData }) => [
	{
		title: loaderData
			? `QR label · ${loaderData.panel.label} | Breaker Buddy`
			: 'QR label | Breaker Buddy',
	},
]
