import { useCallback, useRef, useState } from 'react'
import {
	describePlan,
	type MovableBreaker,
	type MovePlan,
	planMove,
} from '#app/utils/breaker-moves.ts'
import { occupiedSlots } from '#app/utils/breaker-rules.ts'
import { cn } from '#app/utils/misc.tsx'

type ReadyPlan<B extends MovableBreaker> = Extract<MovePlan<B>, { ok: true }>

/** How far a mouse moves before a press becomes a drag */
const DRAG_DISTANCE = 6
/** How long a finger holds still before it picks a breaker up, not scrolls */
const HOLD_MS = 350
/** How far a finger can drift while holding */
const HOLD_DISTANCE = 10
/** Dragging this close to an edge scrolls that way */
const SCROLL_EDGE = 72

interface DragState<B extends MovableBreaker> {
	breaker: B
	/** `data-panel-slot` of the slot under the pointer */
	over: string | null
	plan: MovePlan<B> | null
}

/**
 * Lets breakers in a panel drawing be dragged to other slots. Slots are marked
 * with `data-panel-slot` (their `slotKey`), and `containerProps` goes on an element
 * around all of them. A mouse drags straight away; a finger holds first, so
 * swiping still scrolls.
 */
export function useBreakerDrag<B extends MovableBreaker>({
	panel,
	onMove,
}: {
	panel: { breakers: readonly B[]; breakerCount: number; layout: string }
	/** Leave out when breakers can't be moved */
	onMove?: (plan: ReadyPlan<B>) => void
}) {
	const [drag, setDrag] = useState<DragState<B> | null>(null)
	const active = useRef(false)
	const endPress = useRef<(() => void) | null>(null)
	const suppressClick = useRef(false)
	const pointer = useRef({ x: 0, y: 0 })

	const moveGhost = useCallback((ghost: HTMLElement | null) => {
		if (!ghost) return
		const { x, y } = pointer.current
		// Above the pointer, where a finger doesn't cover it, and on the screen
		const left = Math.min(
			Math.max(8, x - ghost.offsetWidth / 2),
			document.documentElement.clientWidth - ghost.offsetWidth - 8,
		)
		const top = Math.max(8, y - ghost.offsetHeight - 20)
		ghost.style.transform = `translate(${left}px, ${top}px)`
	}, [])
	const ghostRef = useRef<HTMLDivElement | null>(null)

	const containerRef = useCallback((container: HTMLElement | null) => {
		if (!container) return
		// React's touch listeners are passive, so they can't stop the scrolling
		const stopScroll = (event: TouchEvent) => {
			if (active.current) event.preventDefault()
		}
		container.addEventListener('touchmove', stopScroll, { passive: false })
		return () => {
			container.removeEventListener('touchmove', stopScroll)
			endPress.current?.()
		}
	}, [])

	function handlePointerDown(event: React.PointerEvent<HTMLElement>) {
		suppressClick.current = false
		if (!onMove || event.button !== 0 || !event.isPrimary) return
		const container = event.currentTarget
		const slot = slotAt(container, event.target as Element)
		const breaker = panel.breakers.find((b) => b.id === slot?.dataset.breaker)
		if (!slot || !breaker) return

		endPress.current?.()
		const { pointerId } = event
		const touch = event.pointerType === 'touch'
		const from = { x: event.clientX, y: event.clientY }
		pointer.current = from
		const controller = new AbortController()
		const { signal } = controller
		let current: DragState<B> = { breaker, over: null, plan: null }
		let frame = 0

		const update = () => {
			const { x, y } = pointer.current
			const target = slotAt(container, document.elementFromPoint(x, y))
			const over = target?.dataset.panelSlot ?? null
			if (over === current.over) return
			current = {
				breaker,
				over,
				plan: planFor(panel, breaker, over),
			}
			setDrag(current)
		}
		const autoScroll = () => {
			if (scrollNearEdge(container, pointer.current)) update()
			frame = requestAnimationFrame(autoScroll)
		}
		const start = () => {
			active.current = true
			// Keeps events coming when the mouse leaves the window
			slot.setPointerCapture(pointerId)
			setDrag(current)
			frame = requestAnimationFrame(autoScroll)
		}
		const holdTimer = touch ? setTimeout(start, HOLD_MS) : undefined
		const end = () => {
			controller.abort()
			clearTimeout(holdTimer)
			cancelAnimationFrame(frame)
			if (active.current) suppressClick.current = true
			active.current = false
			endPress.current = null
			setDrag(null)
		}
		endPress.current = end

		window.addEventListener(
			'pointermove',
			(move) => {
				if (move.pointerId !== pointerId) return
				pointer.current = { x: move.clientX, y: move.clientY }
				if (!active.current) {
					const distance = Math.hypot(
						move.clientX - from.x,
						move.clientY - from.y,
					)
					if (touch) {
						if (distance > HOLD_DISTANCE) end()
						return
					}
					if (distance < DRAG_DISTANCE) return
					start()
				}
				moveGhost(ghostRef.current)
				update()
			},
			{ signal },
		)
		window.addEventListener(
			'pointerup',
			(up) => {
				if (up.pointerId !== pointerId) return
				const plan = active.current ? current.plan : null
				end()
				if (plan?.ok) onMove(plan)
			},
			{ signal },
		)
		window.addEventListener('pointercancel', end, { signal })
		window.addEventListener('blur', end, { signal })
		// Before the pane's own Escape, which would close it
		window.addEventListener(
			'keydown',
			(key) => {
				if (key.key !== 'Escape' || !active.current) return
				key.stopPropagation()
				end()
			},
			{ signal, capture: true },
		)
		// A long press would otherwise open a menu and cancel the drag
		window.addEventListener(
			'contextmenu',
			(menu) => {
				if (touch) menu.preventDefault()
			},
			{ signal },
		)
	}

	return {
		containerProps: {
			ref: containerRef,
			onPointerDown: handlePointerDown,
			onClickCapture: (event: React.MouseEvent) => {
				// Letting go of a dragged breaker isn't a click on it. Keyboard
				// clicks have no detail and are never the end of a drag.
				if (!suppressClick.current || event.detail === 0) return
				suppressClick.current = false
				event.stopPropagation()
				event.preventDefault()
			},
		},
		/** How a slot looks while a breaker is dragged */
		slotClassName: (key: string, breaker: B | undefined, position: number) => {
			if (!onMove) return null
			return cn(
				breaker &&
					'cursor-grab touch-manipulation select-none [-webkit-touch-callout:none]',
				drag && 'cursor-grabbing',
				drag && breaker && movesWith(drag.breaker, breaker) && 'opacity-40',
				drag?.plan &&
					(drag.plan.ok
						? landsOn(drag.plan, key, breaker, position) &&
							'outline-ring outline-3 outline-offset-2'
						: drag.over === key &&
							'outline-destructive outline-3 outline-offset-2'),
			)
		},
		/** Follows the pointer and says what dropping here does */
		ghost: drag ? (
			<div
				ref={(node) => {
					ghostRef.current = node
					moveGhost(node)
				}}
				aria-hidden
				data-testid="dragged-breaker"
				className="bg-card text-card-foreground pointer-events-none fixed top-0 left-0 z-60 w-max max-w-64 rounded-md border px-3 py-2 text-sm shadow-lg"
			>
				<span className="block truncate font-semibold">
					{drag.breaker.label ?? 'Unlabeled'}
				</span>
				<span
					className={cn(
						'block',
						drag.plan && !drag.plan.ok
							? 'text-destructive'
							: 'text-muted-foreground',
					)}
				>
					{drag.plan ? describePlan(drag.plan) : 'Drop on another slot'}
				</span>
			</div>
		) : null,
	}
}

function slotAt(container: HTMLElement, element: Element | null) {
	const slot = element?.closest<HTMLElement>('[data-panel-slot]')
	return slot && container.contains(slot) ? slot : null
}

/** What dropping on a slot does, or null for the breaker's own slot. */
function planFor<B extends MovableBreaker>(
	panel: { breakers: readonly B[]; breakerCount: number; layout: string },
	breaker: B,
	over: string | null,
) {
	const match = /^(\d+)([AB]?)$/.exec(over ?? '')
	if (!match) return null
	const position = Number(match[1])
	const subPosition = match[2]!
	if (position === breaker.position && subPosition === breaker.subPosition) {
		return null
	}
	return planMove(panel, breaker.id, { position, subPosition })
}

/** The halves of a tandem share a slot and move together. */
function movesWith(dragged: MovableBreaker, other: MovableBreaker) {
	return dragged.position === other.position
}

function landsOn(
	{ breaker: moved, to }: ReadyPlan<MovableBreaker>,
	key: string,
	breaker: MovableBreaker | undefined,
	position: number,
) {
	if (to.position === moved.position) {
		return key === `${to.position}${to.subPosition}`
	}
	const slots = occupiedSlots({ ...moved, ...to })
	return (breaker ? occupiedSlots(breaker) : [position]).some((slot) =>
		slots.includes(slot),
	)
}

/**
 * Scrolls the page, or a panel wider than the screen, when the pointer is near
 * an edge. Returns whether anything moved.
 */
function scrollNearEdge(
	container: HTMLElement,
	{ x, y }: { x: number; y: number },
) {
	// Faster the closer it is to the edge
	const speed = (toStart: number, toEnd: number) =>
		toStart < SCROLL_EDGE
			? -Math.ceil((SCROLL_EDGE - Math.max(0, toStart)) / 6)
			: toEnd < SCROLL_EDGE
				? Math.ceil((SCROLL_EDGE - Math.max(0, toEnd)) / 6)
				: 0
	const before = [window.scrollY, container.scrollLeft]
	const box = container.getBoundingClientRect()
	window.scrollBy(0, speed(y, window.innerHeight - y))
	if (container.scrollWidth > container.clientWidth) {
		container.scrollLeft += speed(x - box.left, box.right - x)
	}
	return window.scrollY !== before[0] || container.scrollLeft !== before[1]
}
