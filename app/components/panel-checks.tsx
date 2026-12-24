import {
	type BreakerWarning,
	type LoadEstimate,
	type PanelWarning,
} from '#app/utils/load-checks.ts'
import { cn } from '#app/utils/misc.tsx'
import { Icon } from './ui/icon.tsx'

function WarningIcon({ level }: { level: BreakerWarning['level'] }) {
	return (
		<Icon
			name={
				level === 'warning' ? 'exclamation-triangle' : 'question-mark-circled'
			}
			className={cn(
				'mt-0.5 size-4 shrink-0 self-start',
				level === 'warning' ? 'text-feeder' : 'text-muted-foreground',
			)}
		/>
	)
}

function WarningText({ warning }: { warning: BreakerWarning }) {
	return (
		<>
			<span className="block font-semibold">{warning.title}</span>
			<span className="text-muted-foreground block">
				{warning.detail}
				{warning.reference ? ` (${warning.reference})` : ''}
			</span>
		</>
	)
}

/**
 * Size warnings for the breaker being edited. They update as the form changes
 * and never stop it from being saved.
 */
export function BreakerWarnings({
	warnings,
	className,
}: {
	warnings: BreakerWarning[]
	className?: string
}) {
	return (
		// Always there, so that a warning that appears is announced
		<div aria-live="polite" aria-label="Size checks" role="group">
			{warnings.length > 0 ? (
				<ul
					className={cn(
						'bg-muted flex flex-col gap-3 rounded-md p-3 text-sm',
						className,
					)}
				>
					{warnings.map((warning, index) => (
						<li key={index} className="flex gap-2">
							<WarningIcon level={warning.level} />
							<div className="min-w-0 wrap-anywhere">
								<WarningText warning={warning} />
							</div>
						</li>
					))}
				</ul>
			) : null}
		</div>
	)
}

/** Every size warning in a panel; picking one opens its breaker. */
export function PanelWarnings({
	warnings,
	onSelect,
	className,
}: {
	warnings: PanelWarning[]
	onSelect: (breakerId: string) => void
	className?: string
}) {
	if (warnings.length === 0) return null
	return (
		<section aria-labelledby="warnings-heading" className={className}>
			<h2 id="warnings-heading" className="mb-2 text-lg font-bold">
				Worth checking
			</h2>
			<ul className="divide-y rounded-lg border text-sm">
				{warnings.map((warning, index) => (
					<li key={index}>
						<button
							type="button"
							onClick={() => onSelect(warning.breakerId)}
							className="hover:bg-muted/50 focus-visible:ring-ring flex w-full gap-3 px-4 py-3 text-left focus-visible:ring-2 focus-visible:outline-none"
						>
							<WarningIcon level={warning.level} />
							<span className="min-w-0 wrap-anywhere">
								<span className="text-muted-foreground block">
									{warning.slot}
								</span>
								<WarningText warning={warning} />
							</span>
						</button>
					</li>
				))}
			</ul>
		</section>
	)
}

const listNames = (names: string[]) => names.join(', ')

/** A panel's estimated load, and what the figure is based on. */
export function LoadEstimatePanel({
	estimate,
	className,
}: {
	estimate: LoadEstimate
	className?: string
}) {
	const { amps, limitAmps, limitedBy, method } = estimate
	const over = amps > limitAmps
	const limit = `${limitAmps}A ${limitedBy === 'feeder' ? 'feeder breaker' : 'panel rating'}`
	return (
		<section aria-labelledby="load-heading" className={className}>
			<h2 id="load-heading" className="mb-2 text-lg font-bold">
				Load estimate
			</h2>
			<div className="rounded-lg border p-4 text-sm">
				<p>
					<span className="text-2xl font-bold tabular-nums">About {amps}A</span>{' '}
					<span className="text-muted-foreground">of the {limit}</span>
				</p>
				<div
					aria-hidden
					className="bg-muted mt-2 h-2 overflow-hidden rounded-full"
				>
					<div
						className={cn(
							'h-full rounded-full',
							over ? 'bg-destructive' : 'bg-primary',
						)}
						style={{ width: `${Math.min(100, (amps / limitAmps) * 100)}%` }}
					/>
				</div>
				{over ? (
					<p className="mt-3 flex gap-2 font-semibold">
						<WarningIcon level="warning" />
						{method === 'home'
							? 'This is more than the panel is rated for. Ask an electrician for a load calculation.'
							: 'Everything running at once would be more than this. That may never happen, but ask an electrician before adding a large load.'}
					</p>
				) : null}
				<p className="mt-3">
					{method === 'home'
						? 'A rough whole-home figure that allows for not everything running at once.'
						: 'What every load we know of would draw if it were all on at once.'}{' '}
					It’s an estimate, not a code load calculation. Don’t use it to decide
					whether something can be added.
				</p>
				<ul className="text-muted-foreground mt-3 list-disc space-y-1 pl-5 wrap-anywhere">
					<li>
						{estimate.enteredCount === 0
							? 'No fixtures have their own watts yet.'
							: `${estimate.enteredCount} fixture${estimate.enteredCount === 1 ? '' : 's'} counted at the watts you entered.`}
					</li>
					{estimate.typical.length > 0 ? (
						<li>
							Guessed from typical sizes:{' '}
							{listNames(
								estimate.typical.map(
									({ name, watts }) =>
										`${name} (${watts.toLocaleString('en-US')} W)`,
								),
							)}
							.
						</li>
					) : null}
					{estimate.missing.length > 0 ? (
						<li>
							<strong className="text-foreground">
								Not counted, so the real load is higher:
							</strong>{' '}
							{listNames(estimate.missing)}. Add their watts to include them.
						</li>
					) : null}
					{estimate.unmapped.length > 0 ? (
						<li>
							<strong className="text-foreground">
								Not counted, because their breaker isn’t known yet:
							</strong>{' '}
							{listNames(estimate.unmapped)}.
						</li>
					) : null}
					{method === 'home' && estimate.hvac.length > 0 ? (
						<li>
							Heating and cooling, counted in full: {listNames(estimate.hvac)}.
						</li>
					) : null}
					{method === 'home' ? (
						<li>
							Lights, outlets, kitchen and laundry circuits are covered by an
							allowance based on floor area (2023 NEC 220.82).
						</li>
					) : null}
					{estimate.needsFloorArea ? (
						<li>
							If this is a home’s main panel, add the home’s floor area under
							Edit for a more realistic figure.
						</li>
					) : null}
				</ul>
			</div>
		</section>
	)
}
