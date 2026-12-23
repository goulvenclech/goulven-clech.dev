import type { FlameState } from "$src/engine"

/** Lengths are in the drawing's units. */
interface Fire {
	drops: number
	/** Middle and half-width of the burning bed. */
	x: number
	reach: number
	size: number
	height: number
}

/**
 * Per drop: place across the bed, height, seconds per rise, head start. Three in
 * the middle keep one always rising.
 */
const DROPS = [
	[0, 1, 1.9, 0],
	[0, 1, 1.9, 0.33],
	[0, 1, 1.9, 0.67],
	[-0.62, 0.52, 1.5, 0],
	[-0.62, 0.52, 1.5, 0.45],
	[0.6, 0.6, 1.7, 0.2],
	[0.6, 0.6, 1.7, 0.7],
] as const

const COLD: Fire = { drops: 0, x: 120, reach: 20, size: 0, height: 20 }
const FIRES: Record<FlameState, Fire> = {
	full: { drops: DROPS.length, x: 120, reach: 56, size: 26, height: 200 },
	weakened: { drops: 3, x: 91, reach: 5, size: 15, height: 100 },
	embers: COLD,
	out: COLD,
}

/** The earlier fire, and the second it gave way at. */
export interface Change {
	from: FlameState
	at: number
}

/** Seconds for which the earlier fire is still seen. */
export const HOLD = 0.35
const CATCH = 1.1

const COAL_LINE = 148
const CELL = 3
const LEFT = 18
const TOP = -70
const COLUMNS = 70
const ROWS = 76
/** How far apart two drops start to merge. */
const BLEND = 8
/** Any smaller, and a piece that lets go looks like a mistake. */
const SMALLEST = 40
const SMALLEST_GAP = 150
/** Tips are never thinner than the grid can see, or they would shimmer. */
const TIP = 1.8

/** Flames that never leave the coals: place, height, width. */
const BED = [
	[0, 1, 1],
	[-0.6, 0.45, 0.8],
	[0.58, 0.52, 0.8],
] as const

const mix = (from: number, to: number, t: number) => from + (to - from) * t
export const clamp = (value: number) => Math.min(1, Math.max(0, value))

const belly = (rise: number) => 0.85 + 0.5 * rise - 0.95 * rise * rise

function draughtAt(up: number, seconds: number, { height }: Fire): number {
	const part = Math.max(0, up) / height
	// A small fire sways almost as much as a tall one.
	const scale = Math.sqrt(height / 168)
	const slow = Math.sin(part * 4.2 - seconds * 2.7) * 16
	const quick = Math.sin(part * 8.3 - seconds * 4.9 + 1) * 5
	return (slow + quick) * scale * Math.min(1.25, part) ** 1.2
}

/** Deterministic, between 0 and 1. */
function chance(drop: number, life: number, salt: number): number {
	const n = Math.sin(drop * 127.1 + life * 311.7 + salt * 74.7) * 43758.5453
	return n - Math.floor(n)
}

function flare(t: number): number {
	return t <= 0 ? 0 : 1 - Math.exp(-5 * t) * Math.cos(4.6 * t)
}

/** Already burning, the fire only leaps up, then settles. */
const surge = (t: number) =>
	t <= 0 ? 0 : 1.6 * Math.exp(-2.6 * t) * Math.sin(3 * t)

function fireAt(seconds: number, state: FlameState, change?: Change): Fire {
	const to = FIRES[state]
	if (!change) return to
	const { from, at } = change
	const start = FIRES[from]
	const since = (seconds - at - HOLD) / CATCH
	if (from === state)
		return {
			...to,
			height: to.height * (1 + 0.4 * surge(since)),
			size: to.size * (1 + 0.2 * surge(since)),
		}
	const t = flare(since)
	// Cold coals have no place of their own: a fire dies where it burned.
	const x = to.drops ? to.x : start.x
	return {
		drops: mix(start.drops, to.drops, clamp(t * 1.3)),
		x: mix(start.drops ? start.x : x, x, t),
		reach: mix(start.reach, to.reach, t),
		size: mix(start.size, to.size, t),
		height: mix(start.height, to.height, t),
	}
}

function heat(
	seconds: number,
	fire: Fire,
	draught: Float32Array,
): Float32Array {
	const field = new Float32Array(COLUMNS * ROWS)
	for (let drop = 0; drop < fire.drops; drop++) {
		const [place, tall, span, start] = DROPS[drop]
		const lives = seconds / span + start + 100
		const life = Math.floor(lives)
		const age = lives - life
		const side = place + (chance(drop, life, 3) - 0.5) * 0.3
		const rise = age ** 1.2
		const height = fire.height * tall * (0.8 + 0.2 * chance(drop, life, 5))
		const radius =
			fire.size *
			clamp(fire.drops - drop) *
			(1 - 0.7 * side * side) *
			(0.6 + 0.4 * chance(drop, life, 6)) *
			Math.min(1, age * 5) *
			(1 - age) ** 0.7
		addDrop(
			field,
			fire.x + side * fire.reach * belly(rise * tall),
			COAL_LINE - height * rise,
			radius,
			// Drawn out on its way up: it makes the tip of the tongue.
			radius * (2.6 + 1.6 * age),
			draught,
		)
	}
	for (const [place, tall, wide] of BED)
		addDrop(
			field,
			fire.x + place * fire.reach,
			COAL_LINE - fire.size * 0.3,
			fire.size * wide * 0.8,
			fire.size * tall * 1.7,
			draught,
		)
	return field
}

/** Only the low flames, so that it stays in one piece. */
function core(
	seconds: number,
	fire: Fire,
	draught: Float32Array,
): Float32Array {
	const field = new Float32Array(COLUMNS * ROWS)
	BED.forEach(([place, tall, wide], flame) => {
		const beat =
			1 + 0.16 * Math.sin(seconds * (2.3 + flame * 0.7) + flame * 2.4)
		addDrop(
			field,
			fire.x + place * fire.reach * 0.7,
			COAL_LINE - fire.size * 0.2,
			fire.size * wide * 0.68,
			fire.height * tall * 0.29 * beat,
			draught,
		)
	})
	return field
}

function addDrop(
	field: Float32Array,
	x: number,
	y: number,
	radius: number,
	length: number,
	draught: Float32Array,
) {
	if (radius < 0.1) return
	// It fades in and out of the others, or the outline would jump.
	const weight = Math.min(1, radius / 3)
	const around = radius + BLEND * 4
	const tip = Math.min(TIP, radius)
	const slope = (radius - tip) / length
	const side = Math.sqrt(1 - slope * slope)
	const top = Math.max(0, Math.floor((y - length - BLEND * 4 - TOP) / CELL))
	const bottom = Math.min(ROWS - 1, Math.ceil((y + around - TOP) / CELL))
	for (let row = top; row <= bottom; row++) {
		const up = y - (TOP + row * CELL)
		const middle = x + draught[row]
		const first = Math.max(0, Math.floor((middle - around - LEFT) / CELL))
		const last = Math.min(
			COLUMNS - 1,
			Math.ceil((middle + around - LEFT) / CELL),
		)
		for (let column = first; column <= last; column++) {
			const across = Math.abs(LEFT + column * CELL - middle)
			const along = up * side - across * slope
			const distance =
				along < 0
					? Math.hypot(across, up) - radius
					: along > side * length
						? Math.hypot(across, up - length) - tip
						: across * side + up * slope - radius
			field[row * COLUMNS + column] += weight * Math.exp(-distance / BLEND)
		}
	}
}

/** Positive clockwise, on a page where y goes down. */
const area = (points: readonly [number, number][]) =>
	points.reduce((sum, [x, y], index) => {
		const [x2, y2] = points[(index + 1) % points.length]
		return sum + (x * y2 - x2 * y) / 2
	}, 0)

function outline(field: Float32Array): string {
	// Nothing burns on the border, so that every line closes on itself.
	const heatAt = (column: number, row: number) =>
		column === 0 || row === 0 || column === COLUMNS - 1 || row === ROWS - 1
			? 1e-4
			: field[row * COLUMNS + column] + 1e-9
	// Each crossing is named by the grid edge it sits on.
	const next = new Map<number, number>()
	const edge = (column: number, row: number, down: boolean) =>
		(row * COLUMNS + column) * 2 + (down ? 1 : 0)
	for (let row = 0; row < ROWS - 1; row++)
		for (let column = 0; column < COLUMNS - 1; column++) {
			const a = heatAt(column, row) > 1
			const b = heatAt(column + 1, row) > 1
			const c = heatAt(column + 1, row + 1) > 1
			const d = heatAt(column, row + 1) > 1
			if (a === b && b === c && c === d) continue
			const top = edge(column, row, false)
			const bottom = edge(column, row + 1, false)
			const left = edge(column, row, true)
			const right = edge(column + 1, row, true)
			// Clockwise, with the fire on the right hand.
			if (a !== b && c !== d && a === c) {
				if (a) next.set(top, right).set(bottom, left)
				else next.set(left, top).set(right, bottom)
				continue
			}
			const sides: [boolean, boolean, number][] = [
				[a, b, top],
				[b, c, right],
				[c, d, bottom],
				[d, a, left],
			]
			let enter = 0
			let leave = 0
			for (const [one, two, at] of sides)
				if (one && !two) leave = at
				else if (!one && two) enter = at
			next.set(leave, enter)
		}
	const point = (at: number): [number, number] => {
		const down = at % 2
		const node = at >> 1
		const row = Math.floor(node / COLUMNS)
		const column = node % COLUMNS
		// The logarithm is the distance to the outline.
		const one = Math.log(heatAt(column, row))
		const two = Math.log(
			down ? heatAt(column, row + 1) : heatAt(column + 1, row),
		)
		const part = one / (one - two)
		return [
			LEFT + (column + (down ? 0 : part)) * CELL,
			TOP + (row + (down ? part : 0)) * CELL,
		]
	}
	let path = ""
	while (next.size > 0) {
		const points: [number, number][] = []
		let [at] = next.keys()
		while (next.has(at)) {
			points.push(point(at))
			const to = next.get(at)!
			next.delete(at)
			at = to
		}
		// A gap turns the other way round: its area is negative.
		const size = area(points)
		if (size < SMALLEST && size > -SMALLEST_GAP) continue
		points.forEach(([x, y], index) => {
			const [x2, y2] = points[(index + 1) % points.length]
			const middle = `${((x + x2) / 2).toFixed(1)} ${((y + y2) / 2).toFixed(1)}`
			path +=
				index === 0
					? `M${middle}`
					: `Q${x.toFixed(1)} ${y.toFixed(1)} ${middle}`
		})
		const [x, y] = points[0]
		const [x2, y2] = points[1]
		path += `Q${x.toFixed(1)} ${y.toFixed(1)} ${((x + x2) / 2).toFixed(1)} ${((y + y2) / 2).toFixed(1)}Z`
	}
	return path
}

export function flame(
	seconds: number,
	state: FlameState,
	change?: Change,
): { body: string; core: string } {
	const fire = fireAt(seconds, state, change)
	if (fire.size < 0.1) return { body: "", core: "" }
	const draught = Float32Array.from({ length: ROWS }, (_, row) =>
		draughtAt(COAL_LINE - TOP - row * CELL, seconds, fire),
	)
	const body = heat(seconds, fire, draught)
	// The core never comes closer to the edge than this.
	const inside = Math.exp(-6 / BLEND)
	const hot = core(seconds, fire, draught).map((value, node) =>
		Math.min(value, body[node] * inside),
	)
	return { body: outline(body), core: outline(hot) }
}
