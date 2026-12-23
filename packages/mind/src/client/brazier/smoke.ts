import type { FlameState } from "$src/engine"
import { clamp, HOLD, type Change } from "./flame"

/** The coal where the last flame burned. */
const SOURCE = { x: 91, y: 134 }
const LEAN = 24
const SPEED = 24
const LIFE = 5
/** Seconds between two points of the thread. */
const STEP = 0.1
const WIDTH = 4.4
const THINNEST = 0.55

type Point = readonly [number, number]

/**
 * Each point keeps the drift of the moment it left the coal, so that the shape
 * rises.
 */
export function smoke(
	seconds: number,
	state: FlameState,
	change?: Change,
): string {
	const smokes = state === "embers"
	if (!smokes && change?.from !== "embers") return ""
	// From the first moment, it clears the coal just as the last flame dies on it.
	const isNew = smokes && change && change.from !== "embers"
	const starts = isNew ? change.at : -Infinity
	const ends = !smokes && change ? change.at + HOLD : Infinity
	// The new fire draws up what is left.
	const drawn = Math.max(0, seconds - ends)
	const last = Math.floor(Math.min(seconds, ends) / STEP)

	const at = (left: number) => {
		const age = clamp((seconds - left + 8 * drawn * drawn) / LIFE)
		const up = age * LIFE * SPEED
		// The small curl keeps the last wisps from going straight.
		const swing =
			Math.sin(left * 2.2) * 10 +
			Math.sin(left * 1.27 + 2) * 5 +
			Math.sin(left * 4.7) * 3.5
		const draught = Math.sin(seconds * 0.6 - age * 2) * 8
		const puffs =
			0.72 + 0.3 * Math.sin(left * 2.5 + 1) + 0.14 * Math.sin(left * 1.1)
		// The first one is always a full one, or the coals would stay bare for long.
		const puff = Math.max(puffs, 1 - (left - starts) / 2)
		const point: Point = [
			SOURCE.x + LEAN * age + swing * age + draught * age ** 1.5,
			SOURCE.y - up,
		]
		const half =
			WIDTH *
			Math.min(1, 0.3 + age * 2.2) *
			(puff - 0.95 * age ** 1.8) *
			clamp((left - starts) * 1.4)
		return { point, half: age < 1 ? half : 0 }
	}

	let path = ""
	let left: Point[] = []
	let right: Point[] = []
	const close = () => {
		if (right.length > 0) path += smooth([...left, ...right.reverse()])
		left = []
		right = []
	}
	let before: { moment: number; half: number; isDrawn: boolean } | undefined
	const draw = (moment: number) => {
		const { point, half } = at(moment)
		const [x, y] = point
		const isDrawn = half >= THINNEST
		if (before && before.isDrawn !== isDrawn) {
			// Where the thread runs out, between two points, or its tip would climb in steps.
			const part = (before.half - THINNEST) / (before.half - half)
			const tip = at(before.moment + (moment - before.moment) * part).point
			// Twice, for the curve to go right through it.
			left.push(tip, tip)
		}
		before = { moment, half, isDrawn }
		if (!isDrawn) {
			close()
			return
		}
		const [x2, y2] = at(moment - 0.02).point
		const length = Math.hypot(x2 - x, y2 - y) || 1
		const across = ((y - y2) / length) * half
		const down = ((x2 - x) / length) * half
		left.push([x - across, y - down])
		right.push([x + across, y + down])
	}
	draw(Math.min(seconds, ends))
	for (
		let point = last;
		point * STEP > Math.max(starts, seconds - LIFE);
		point--
	)
		draw(point * STEP)
	close()
	return path
}

function smooth(points: Point[]): string {
	const middle = (index: number) => {
		const [x, y] = points[index % points.length]
		const [x2, y2] = points[(index + 1) % points.length]
		return `${((x + x2) / 2).toFixed(1)} ${((y + y2) / 2).toFixed(1)}`
	}
	const curves = points.map(
		([x, y], index) => `Q${x.toFixed(1)} ${y.toFixed(1)} ${middle(index)}`,
	)
	return `M${middle(points.length - 1)}${curves.join("")}Z`
}
