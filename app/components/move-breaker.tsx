import { useEffect, useRef, useState } from 'react'
import { useFetcher } from 'react-router'
import { toast } from 'sonner'
import {
	applyPlacements,
	breakerNames,
	describePlan,
	type MovableBreaker,
	type MovePlan,
	type Placement,
	planMove,
	slotName,
} from '#app/utils/breaker-moves.ts'
import { isTandem } from '#app/utils/breaker-rules.ts'
import { type FormResult } from '#app/utils/panel-validation.ts'
import { SelectField } from './forms.tsx'
import { Button } from './ui/button.tsx'
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from './ui/dialog.tsx'

export type ReadyPlan = Extract<MovePlan, { ok: true }>

const TOAST_ID = 'move-breaker'

/**
 * Saves moves of a panel's breakers. The returned `breakers` are already in
 * their new places while a move is being saved. `onPlace` is called with those
 * places as they take effect, and returns how to go back if the move is refused.
 */
export function useMoveBreakers<B extends MovableBreaker>({
	breakers,
	panelHref,
	onPlace,
}: {
	breakers: B[]
	/** The panel page, which moves are saved to */
	panelHref: string
	onPlace: (placements: Placement[]) => () => void
}) {
	const fetcher = useFetcher<FormResult>()
	const lastMove = useRef<{
		message: string
		before: Placement[]
		canUndo: boolean
		putBack: () => void
	} | null>(null)
	const pending = fetcher.formData?.get('placements')

	function place(
		placements: Placement[],
		message: string,
		{ canUndo = true } = {},
	) {
		lastMove.current = {
			message,
			before: breakers
				.filter((b) => placements.some((p) => p.id === b.id))
				.map(({ id, position, positionEnd, subPosition }) => ({
					id,
					position,
					positionEnd,
					subPosition,
				})),
			canUndo,
			putBack: onPlace(placements),
		}
		void fetcher.submit(
			{ intent: 'place-breakers', placements: JSON.stringify(placements) },
			{ method: 'post', action: panelHref },
		)
	}

	function showResult(result: FormResult) {
		const move = lastMove.current
		if (!move) return
		lastMove.current = null
		if (result.status === 'error') {
			move.putBack()
			toast.error(result.formErrors[0] ?? 'The breaker couldn’t be moved', {
				id: TOAST_ID,
				action: null,
			})
			return
		}
		toast.success(move.message, {
			id: TOAST_ID,
			duration: 8000,
			action: move.canUndo
				? {
						label: 'Undo',
						onClick: () =>
							latest.current.place(move.before, 'Move undone', {
								canUndo: false,
							}),
					}
				: null,
		})
	}

	// The toast outlives the render that shows it, so its Undo needs the latest
	const latest = useRef({ place, showResult })
	useEffect(() => {
		latest.current = { place, showResult }
	})
	useEffect(() => {
		if (fetcher.state === 'idle' && fetcher.data) {
			latest.current.showResult(fetcher.data)
		}
	}, [fetcher.state, fetcher.data])
	// Undo only works from this page
	useEffect(() => () => void toast.dismiss(TOAST_ID), [])

	return {
		breakers:
			typeof pending === 'string'
				? applyPlacements(breakers, JSON.parse(pending) as Placement[])
				: breakers,
		saving: fetcher.state !== 'idle',
		move: (plan: ReadyPlan) => place(plan.placements, movedMessage(plan)),
	}
}

function movedMessage({ breaker, to, displaced }: ReadyPlan) {
	const name = breakerNames([breaker])
	return displaced.length > 0
		? `Swapped ${name} with ${breakerNames(displaced)}`
		: `Moved ${name} to ${slotName(to)}`
}

/**
 * Moves a breaker by choosing a slot from a list: the way to do it without
 * dragging.
 */
export function MoveBreakerDialog({
	breaker,
	panel,
	disabled,
	onMove,
}: {
	breaker: MovableBreaker
	panel: {
		breakers: readonly MovableBreaker[]
		breakerCount: number
		layout: string
	}
	disabled?: boolean
	onMove: (plan: ReadyPlan) => void
}) {
	const [open, setOpen] = useState(false)
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger asChild>
				<Button variant="outline" size="sm" disabled={disabled}>
					Move breaker
				</Button>
			</DialogTrigger>
			<DialogContent className="sm:max-w-[400px]">
				<MoveBreakerForm
					breaker={breaker}
					panel={panel}
					onMove={(plan) => {
						setOpen(false)
						onMove(plan)
					}}
				/>
			</DialogContent>
		</Dialog>
	)
}

function MoveBreakerForm({
	breaker,
	panel,
	onMove,
}: Pick<
	React.ComponentProps<typeof MoveBreakerDialog>,
	'breaker' | 'panel' | 'onMove'
>) {
	const options = moveOptions(breaker, panel)
	const [target, setTarget] = useState('')
	const plan = options.find((option) => option.value === target)?.plan

	return (
		<form
			className="min-w-0"
			onSubmit={(event) => {
				event.preventDefault()
				if (plan) onMove(plan)
			}}
		>
			<DialogHeader className="mb-4">
				<DialogTitle>Move {breakerNames([breaker])}</DialogTitle>
				<DialogDescription>
					Its fixtures and settings go with it
					{isTandem(breaker.type) ? ', and so does its other half' : ''}. A
					breaker already in the slot swaps places with it.
				</DialogDescription>
			</DialogHeader>
			{options.length > 0 ? (
				<SelectField
					labelProps={{ children: 'Move to' }}
					selectProps={{
						name: 'target',
						onValueChange: setTarget,
					}}
					options={options.map(({ value, label }) => ({ value, label }))}
					placeholder="Choose a slot"
				/>
			) : (
				<p className="text-muted-foreground pb-6 text-sm">
					There’s no other slot in this panel it fits in.
				</p>
			)}
			<DialogFooter className="gap-2">
				<DialogClose asChild>
					<Button type="button" variant="outline">
						Cancel
					</Button>
				</DialogClose>
				<Button type="submit" disabled={!plan}>
					{plan && plan.displaced.length > 0 ? 'Swap breakers' : 'Move breaker'}
				</Button>
			</DialogFooter>
		</form>
	)
}

/** Every place in the panel a breaker can go, in slot order. */
function moveOptions(
	breaker: MovableBreaker,
	panel: React.ComponentProps<typeof MoveBreakerDialog>['panel'],
) {
	// A 2-pole breaker is one choice, listed at its first slot
	const secondPoles = new Set(
		panel.breakers.filter((b) => b.id !== breaker.id).map((b) => b.positionEnd),
	)
	const options = []
	for (let position = 1; position <= panel.breakerCount; position++) {
		if (secondPoles.has(position)) continue
		const subPosition =
			position === breaker.position && isTandem(breaker.type)
				? breaker.subPosition === 'A'
					? 'B'
					: 'A'
				: ''
		const plan = planMove(panel, breaker.id, { position, subPosition })
		if (!plan.ok) continue
		const place = slotName(plan.to).replace(/^s/, 'S')
		options.push({
			value: `${position}${subPosition}`,
			label:
				plan.displaced.length > 0
					? `${place}: ${describePlan(plan).replace(/^S/, 's')}`
					: `${place}: empty`,
			plan,
		})
	}
	return options
}
