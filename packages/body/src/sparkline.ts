export const SPARKLINE_WIDTH = 288
export const SPARKLINE_HEIGHT = 64
const PAD = 6

export interface Sparkline {
	/** SVG path data; gaps (nulls) break the line so a missed week stays visible. */
	path: string
	/** Segments across interior gaps only; leading and trailing gaps stay open. */
	bridges: string
	last: { x: number; y: number } | null
}

/** Floor and ceiling the scale always spans; values outside push them out. */
export interface SparklineBounds {
	min: number
	max: number
}

export function spanningBounds(
	values: readonly (number | null)[],
	span: number,
): SparklineBounds | undefined {
	const present = values.flatMap((value) => (value === null ? [] : [value]))
	if (present.length === 0) return undefined
	const middle = (Math.min(...present) + Math.max(...present)) / 2
	return { min: middle - span / 2, max: middle + span / 2 }
}

export function sparkline(
	values: readonly (number | null)[],
	bounds?: SparklineBounds,
): Sparkline {
	const present = values.flatMap((value) => (value === null ? [] : [value]))
	const scale = bounds ? [...present, bounds.min, bounds.max] : present
	const max = Math.max(...scale)
	const min = Math.min(...scale)

	const x = (index: number) =>
		values.length === 1
			? SPARKLINE_WIDTH / 2
			: PAD + (index * (SPARKLINE_WIDTH - 2 * PAD)) / (values.length - 1)
	const y = (value: number) =>
		max === min
			? SPARKLINE_HEIGHT / 2
			: SPARKLINE_HEIGHT -
				PAD -
				((value - min) * (SPARKLINE_HEIGHT - 2 * PAD)) / (max - min)

	let path = ""
	let bridges = ""
	let pen = false
	let last: { x: number; y: number } | null = null
	for (const [index, value] of values.entries()) {
		if (value === null) {
			pen = false
			continue
		}
		const point = `${x(index).toFixed(1)} ${y(value).toFixed(1)}`
		if (!pen && last)
			bridges += `M${last.x.toFixed(1)} ${last.y.toFixed(1)} L${point} `
		path += `${pen ? "L" : "M"}${point} `
		pen = true
		last = { x: x(index), y: y(value) }
	}
	return { path: path.trim(), bridges: bridges.trim(), last }
}
