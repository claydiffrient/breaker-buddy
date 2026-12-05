import { encode } from 'uqr'
import { cn } from '#app/utils/misc.tsx'

/**
 * A QR code drawn as one SVG path, so it scales crisply to any print size.
 * Always black on white with a quiet zone, whatever the theme, so phones can
 * read it.
 */
export function QrCode({
	value,
	title,
	className,
}: {
	value: string
	title?: string
	className?: string
}) {
	// Medium error correction survives a scuffed or slightly dirty sticker
	const { size, data } = encode(value, { ecc: 'M', border: 4 })
	let path = ''
	data.forEach((row, y) => {
		row.forEach((dark, x) => {
			if (dark) path += `M${x} ${y}h1v1h-1z`
		})
	})
	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			viewBox={`0 0 ${size} ${size}`}
			shapeRendering="crispEdges"
			role="img"
			aria-label={title ?? 'QR code'}
			className={cn('bg-white', className)}
		>
			{title ? <title>{title}</title> : null}
			<rect width={size} height={size} fill="#fff" />
			<path d={path} fill="#000" />
		</svg>
	)
}
