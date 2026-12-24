import { data, Link } from 'react-router'
import { QrCode } from '#app/components/qr-code.tsx'
import { Button } from '#app/components/ui/button.tsx'
import { Icon } from '#app/components/ui/icon.tsx'
import { requireUserId } from '#app/utils/auth.server.ts'
import {
	circuitDirectoryRows,
	type DirectoryCircuit,
} from '#app/utils/circuit-directory.ts'
import { getHints } from '#app/utils/client-hints.tsx'
import { prisma } from '#app/utils/db.server.ts'
import { cn } from '#app/utils/misc.tsx'
import { getShareUrl } from '#app/utils/share.server.ts'
import { type Route } from './+types/panels.$panelId_.directory.ts'

/** A printable list of every circuit in a panel, for the panel door. */
export async function loader({ request, params }: Route.LoaderArgs) {
	const userId = await requireUserId(request)
	const panel = await prisma.panel.findFirst({
		where: { id: params.panelId, ownerId: userId },
		select: {
			id: true,
			label: true,
			location: true,
			panelAmperage: true,
			breakerCount: true,
			layout: true,
			shareToken: true,
			fedBy: {
				select: {
					position: true,
					positionEnd: true,
					panel: { select: { label: true } },
				},
			},
			breakers: {
				orderBy: [{ position: 'asc' }, { subPosition: 'asc' }],
				select: {
					position: true,
					positionEnd: true,
					subPosition: true,
					type: true,
					amperage: true,
					label: true,
					gfci: true,
					afci: true,
					fixtures: { orderBy: { name: 'asc' }, select: { name: true } },
					subpanel: { select: { label: true } },
				},
			},
		},
	})
	if (!panel) throw new Response('Panel not found', { status: 404 })

	const { shareToken, ...rest } = panel
	return data({
		panel: rest,
		panelPath: `/users/${params.username}/panels/${panel.id}`,
		shareUrl: shareToken ? getShareUrl(request, shareToken) : null,
		// Formatted here so the server and browser render the same text
		printedOn: new Intl.DateTimeFormat('en-US', {
			dateStyle: 'long',
			timeZone: getHints(request).timeZone,
		}).format(new Date()),
	})
}

type DirectoryBreaker =
	Route.ComponentProps['loaderData']['panel']['breakers'][number]

export default function PanelDirectoryRoute({
	loaderData,
}: Route.ComponentProps) {
	const { panel, panelPath, shareUrl, printedOn } = loaderData
	const rows = circuitDirectoryRows(panel)
	const columns = rows[0]?.length ?? 1
	// Letter paper has about 8.4in left for rows below the heading. Small
	// panels get roomy rows, and large ones shrink towards fitting on one page,
	// with some height to spare for circuits that wrap onto a second line.
	const rowHeight = Math.min(0.38, Math.max(0.2, 7 / rows.length))
	const compact = rows.length > 16

	return (
		<div className="container pt-8 pb-12 print:max-w-none print:p-0">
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

			{/* A sheet of paper: always black on white, whatever the theme. Narrow
			    screens scroll it rather than squeeze it. */}
			<div className="overflow-x-auto print:overflow-visible">
				<div className="print-sheet mx-auto w-[8.5in] rounded-lg border bg-white p-[0.5in] text-black print:w-auto print:rounded-none print:border-0 print:p-0">
					<header className="mb-3 flex items-end justify-between gap-4">
						<div className="min-w-0">
							<h1 className="text-2xl font-bold wrap-anywhere">
								{panel.label}
							</h1>
							<p className="text-sm">
								{[
									panel.location,
									`${panel.panelAmperage}A`,
									`${panel.breakerCount} slots`,
								]
									.filter(Boolean)
									.join(' · ')}
							</p>
							{panel.fedBy ? (
								<p className="text-sm">
									Fed from {panel.fedBy.panel.label},{' '}
									{panel.fedBy.positionEnd != null
										? `slots ${panel.fedBy.position} and ${panel.fedBy.positionEnd}`
										: `slot ${panel.fedBy.position}`}
								</p>
							) : null}
							<p className="text-xs text-neutral-600">Printed {printedOn}</p>
						</div>
						{shareUrl ? (
							<div className="flex shrink-0 items-center gap-1 text-right text-xs">
								<p className="w-20">Scan for the latest version</p>
								<QrCode
									value={shareUrl}
									title={`QR code for ${panel.label}`}
									className="size-[1in]"
								/>
							</div>
						) : null}
					</header>

					<table
						className={cn(
							'w-full table-fixed border-collapse border-2 border-black',
							compact ? 'text-xs' : 'text-sm',
						)}
					>
						<caption className="sr-only">
							Circuit directory for {panel.label}
						</caption>
						<colgroup>
							{Array.from({ length: columns }, (_, i) => [
								<col key={`${i}-slot`} className="w-9" />,
								<col key={`${i}-circuit`} />,
							])}
						</colgroup>
						{/* Repeated by the browser at the top of every printed page */}
						<thead>
							<tr>
								{Array.from({ length: columns }, (_, i) => [
									<th
										key={`${i}-slot`}
										scope="col"
										className="border border-black bg-neutral-200 py-1"
									>
										<span aria-hidden>#</span>
										<span className="sr-only">Slot</span>
									</th>,
									<th
										key={`${i}-circuit`}
										scope="col"
										className="border border-black bg-neutral-200 px-2 py-1"
									>
										<span className="flex justify-between">
											<span>Circuit</span> <span>Amps</span>
										</span>
									</th>,
								])}
							</tr>
						</thead>
						<tbody>
							{rows.map((row) => (
								<tr
									key={row[0]!.slot}
									className="break-inside-avoid"
									style={{ height: `${rowHeight}in` }}
								>
									{row.map(({ slot, circuit }) => [
										<th
											key={`${slot}-slot`}
											scope="row"
											className="border border-black bg-neutral-100 font-bold"
										>
											{slot}
										</th>,
										circuit ? (
											<td
												key={`${slot}-circuit`}
												rowSpan={
													circuit.kind === 'breaker' ? circuit.rowSpan : 1
												}
												className="border border-black px-2 py-0.5"
											>
												<Circuit circuit={circuit} />
											</td>
										) : null,
									])}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</div>
		</div>
	)
}

function Circuit({ circuit }: { circuit: DirectoryCircuit<DirectoryBreaker> }) {
	switch (circuit.kind) {
		case 'empty':
			return <Muted>Empty</Muted>
		case 'second-pole':
			return <Muted>Second pole of slot {circuit.firstSlot}</Muted>
		case 'breaker':
			return <BreakerLine breaker={circuit.breaker} />
		case 'tandem':
			return circuit.halves.map(({ half, breaker }) => (
				<div key={half} className="flex items-baseline gap-1.5 leading-tight">
					<span className="font-bold">{half}</span>
					<div className="min-w-0 flex-1">
						{breaker ? <BreakerLine breaker={breaker} /> : <Muted>Empty</Muted>}
					</div>
				</div>
			))
	}
}

function BreakerLine({ breaker }: { breaker: DirectoryBreaker }) {
	const fixtures = breaker.fixtures.map((f) => f.name).filter(Boolean)
	const name =
		breaker.label ||
		(breaker.subpanel || fixtures.length > 0 ? null : 'Unlabeled')
	// Spelled out, since paper has no tooltip to explain an abbreviation
	const protection = [breaker.gfci && 'GFCI', breaker.afci && 'AFCI']
		.filter(Boolean)
		.join(' + ')
	const powers = breaker.subpanel
		? `Feeds ${breaker.subpanel.label}`
		: fixtures.join(', ')
	return (
		<div className="flex items-baseline justify-between gap-2 leading-tight">
			<p className="min-w-0 wrap-anywhere">
				{name ? (
					<span
						className={breaker.label ? 'font-semibold' : 'text-neutral-500'}
					>
						{name}
					</span>
				) : null}
				{name && protection ? ` (${protection})` : null}
				{name && powers ? ': ' : null}
				{powers}
				{!name && protection ? ` (${protection})` : null}
			</p>
			<span className="shrink-0 tabular-nums">{breaker.amperage}</span>
		</div>
	)
}

function Muted({ children }: { children: React.ReactNode }) {
	return <span className="text-neutral-500">{children}</span>
}

export const meta: Route.MetaFunction = ({ loaderData }) => [
	{
		title: loaderData
			? `Circuit directory · ${loaderData.panel.label} | Breaker Buddy`
			: 'Circuit directory | Breaker Buddy',
	},
]
