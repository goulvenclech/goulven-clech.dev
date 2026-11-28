import { SPARKLINE_HEIGHT, SPARKLINE_WIDTH } from "./sparkline"

const BAR_SHARE = 0.6
// The dotted baseline needs a unit of stroke below it; the tallest bar
// keeps the same margin above.
const BASELINE = SPARKLINE_HEIGHT - 1
const TALLEST = BASELINE - 1
// Tall enough to read a zero as a logged week rather than a missing one.
const STUB = 2

export interface Column {
	index: number
	x: number
	y: number
	width: number
	height: number
}

export interface Columns {
	bars: Column[]
	untracked: string
}

export function columns(values: readonly (number | null)[]): Columns {
	const slot = SPARKLINE_WIDTH / values.length
	const width = slot * BAR_SHARE
	const centre = (index: number) => slot * index + slot / 2
	const max = Math.max(...values.map((value) => value ?? 0))

	const bars = values.flatMap((value, index) => {
		if (value === null) return []
		const height = max === 0 ? STUB : Math.max(STUB, (value / max) * TALLEST)
		return [
			{
				index,
				x: centre(index) - width / 2,
				y: BASELINE - height,
				width,
				height,
			},
		]
	})

	const leading = values.findIndex((value) => value !== null)
	const untrackedCount = leading === -1 ? values.length : leading
	const untracked =
		untrackedCount === 0
			? ""
			: `M${centre(0).toFixed(1)} ${BASELINE.toFixed(1)} L${centre(untrackedCount - 1).toFixed(1)} ${BASELINE.toFixed(1)}`
	return { bars, untracked }
}
