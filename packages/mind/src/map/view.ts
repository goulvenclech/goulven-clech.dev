/** What a map shows: a window on it, and how it moves. */

export interface Box {
	x: number
	y: number
	w: number
	h: number
}
export type Point = readonly [x: number, y: number]

/** Closest a map gets, against the whole of it. */
const CLOSEST = 14

/** The smallest window of this shape that holds the box. */
export function around({ x, y, w, h }: Box, ratio: number): Box {
	const width = Math.max(w, h * ratio)
	const height = width / ratio
	return {
		x: x + w / 2 - width / 2,
		y: y + h / 2 - height / 2,
		w: width,
		h: height,
	}
}

/** Air around the places to pick from, against the longest side of their box. */
const AIR = 0.05

/** The part of a map that holds these places, some of which run off it. */
export function framed(
	places: readonly Box[],
	map: { w: number; h: number },
): Box {
	const { x, y, w, h } = joined(places)
	const air = AIR * Math.max(w, h)
	const [left, top] = [Math.max(0, x - air), Math.max(0, y - air)]
	return {
		x: left,
		y: top,
		w: Math.min(map.w, x + w + air) - left,
		h: Math.min(map.h, y + h + air) - top,
	}
}

/** As much of the map in a window of another shape, around the same middle. */
export function reshaped({ x, y, w, h }: Box, ratio: number): Box {
	const wide = Math.sqrt(w * h * ratio)
	const high = wide / ratio
	return { x: x + (w - wide) / 2, y: y + (h - high) / 2, w: wide, h: high }
}

/** A window no larger than the map, nor closer than it may come. */
export const widthOn = (whole: Box, w: number): number =>
	Math.min(whole.w, Math.max(whole.w / CLOSEST, w))

/** Keeps the window on the map, and its size within reason. */
export function held(view: Box, whole: Box): Box {
	const w = widthOn(whole, view.w)
	const h = (w * view.h) / view.w
	const middle = (at: number, size: number, from: number, length: number) =>
		size >= length
			? from + length / 2
			: Math.min(from + length - size / 2, Math.max(from + size / 2, at))
	const cx = middle(view.x + view.w / 2, w, whole.x, whole.w)
	const cy = middle(view.y + view.h / 2, h, whole.y, whole.h)
	return { x: cx - w / 2, y: cy - h / 2, w, h }
}

/**
 * `by` times closer, or as close as the map may come, with the point under the
 * finger staying under it.
 */
export function zoomed(view: Box, by: number, [x, y]: Point, whole: Box): Box {
	const part = widthOn(whole, view.w / by) / view.w
	return {
		x: x - (x - view.x) * part,
		y: y - (y - view.y) * part,
		w: view.w * part,
		h: view.h * part,
	}
}

/**
 * Moved as little as it takes to have these points in the window, with some
 * air between them and its edges.
 */
export function showing(view: Box, points: readonly Point[], air: number): Box {
	const box = joined(points.map(([x, y]) => ({ x, y, w: 0, h: 0 })))
	const moved = (from: number, length: number, first: number, size: number) =>
		size + 2 * air > length
			? first + (size - length) / 2
			: Math.min(first - air, Math.max(first + size + air - length, from))
	return {
		...view,
		x: moved(view.x, view.w, box.x, box.w),
		y: moved(view.y, view.h, box.y, box.h),
	}
}

export const between = (from: Box, to: Box, t: number): Box => ({
	x: from.x + (to.x - from.x) * t,
	y: from.y + (to.y - from.y) * t,
	w: from.w + (to.w - from.w) * t,
	h: from.h + (to.h - from.h) * t,
})

export const joined = (boxes: readonly Box[]): Box => {
	const x = Math.min(...boxes.map((box) => box.x))
	const y = Math.min(...boxes.map((box) => box.y))
	return {
		x,
		y,
		w: Math.max(...boxes.map((box) => box.x + box.w)) - x,
		h: Math.max(...boxes.map((box) => box.y + box.h)) - y,
	}
}

/** Part of the map kept around what is seen up close, on each side. */
const CONTEXT = 0.4

/**
 * What a box needs around it to be recognised: a margin of its own size, and
 * as much of the map in a wide window as in a tall one. The box can be a point.
 */
export function closeUp(
	{ x, y, w, h }: Box,
	map: { w: number; h: number },
	ratio: number,
): Box {
	const margin = CONTEXT * Math.max(w, h)
	const high = Math.max(
		h + 2 * margin,
		(w + 2 * margin) / ratio,
		CONTEXT * Math.sqrt((map.w * map.h) / ratio),
	)
	const wide = high * ratio
	return { x: x + (w - wide) / 2, y: y + (h - high) / 2, w: wide, h: high }
}

/** Pixels between a name and what it names. */
const BESIDE = 12
/** Pixels between a name and the edge of the map, or what it must not cover. */
const CLEAR = 5

/** Where a name can go beside a river, the best first, in pixels. */
export function spotsAlong(
	line: readonly Point[],
	[wide, high]: Point,
	room: { w: number; h: number },
): Point[] {
	const seen = line.filter(
		([x, y]) => x >= 0 && y >= 0 && x <= room.w && y <= room.h,
	)
	const along = seen.length > 0 ? seen : line
	return [0.5, 0.35, 0.65, 0.2, 0.8].flatMap((part): Point[] => {
		const [x, y] = along[Math.floor(part * (along.length - 1))]!
		return [
			[x + BESIDE, y - high / 2],
			[x - BESIDE - wide, y - high / 2],
			[x - wide / 2, y - BESIDE - high],
			[x - wide / 2, y + BESIDE],
		]
	})
}

/** The same around any other place. */
export function spotsAround(
	{ x, y, w, h }: Box,
	middle: number,
	[wide, high]: Point,
	isBelow: boolean,
): Point[] {
	const above: Point = [middle - wide / 2, y - BESIDE - high]
	const below: Point = [middle - wide / 2, y + h + BESIDE]
	const level = y + (h - high) / 2
	return [
		...(isBelow ? [below, above] : [above, below]),
		[x - BESIDE - wide, level],
		[x + w + BESIDE, level],
	]
}

/** The first spot, inside the map, where a name covers the fewest points. */
export function clearest(
	spots: readonly Point[],
	[wide, high]: Point,
	room: { w: number; h: number },
	points: readonly Point[],
): Point {
	let best = { at: [0, 0] as Point, covers: Infinity }
	for (const [x, y] of spots) {
		const left = Math.min(room.w - wide - CLEAR, Math.max(CLEAR, x))
		const top = Math.min(room.h - high - CLEAR, Math.max(CLEAR, y))
		const covers = points.filter(
			([a, b]) =>
				a > left - CLEAR &&
				a < left + wide + CLEAR &&
				b > top - CLEAR &&
				b < top + high + CLEAR,
		).length
		if (covers < best.covers) best = { at: [left, top], covers }
	}
	return best.at
}

/** Its middle and those of its sides. */
export const landmarks = ({ x, y, w, h }: Box): Point[] => [
	[x + w / 2, y + h / 2],
	[x, y + h / 2],
	[x + w, y + h / 2],
	[x + w / 2, y],
	[x + w / 2, y + h],
]

/** Two targets a finger tells apart, in pixels between their middles. */
const FINGER = 44
/** One tap goes no closer than this at once, or the place would be lost. */
const STEP = { least: 2.2, most: 6 }

/**
 * How far from what is drawn a tap still means it, in pixels. On a map with no
 * land to tap, rivers and ranges have no edge to be strict about.
 */
export const TOLERANCE = { land: 11, area: 11, line: 13, point: 22 }
/** The same for a small place with another country under the finger. */
const NEAR = 14
/** Zoomed out further than this, two places under one finger are a guess. */
const CLOSE = 2

/** A place under a finger. */
export interface Hit {
	id: string
	/** Pixels from the tap. */
	gap: number
	/** Easy to miss, so what a finger can hit is larger than what is drawn. */
	isSmall: boolean
	/** From its middle to the tap, against its size: a desert and a range overlap. */
	off: number
	/** The tap is on it, not beside it. */
	isUnder: boolean
}

/** Which of them a tap picks, or whether the map must come closer to tell. */
export function meantBy(
	all: readonly Hit[],
	on: {
		zoom: number
		isLine: boolean
		/** The tap is on some land, asked for or not. */
		isOnLand: boolean
	},
): { pick: string | null } | "closer" {
	// Inside a country, a large neighbour is not a near miss.
	const hits = on.isOnLand
		? all.filter(({ isUnder, isSmall }) => isUnder || isSmall)
		: all
	if (hits.length < 2) return { pick: hits[0]?.id ?? null }
	if (on.zoom < CLOSE) return "closer"
	const small = hits
		.filter(({ isSmall }) => isSmall)
		.toSorted((a, b) => a.gap - b.gap)
	const large = hits
		.filter(({ isSmall }) => !isSmall)
		.toSorted((a, b) => a.off - b.off)
	const isBetween = small.length > 1 || (large.length > 1 && !on.isOnLand)
	// Rivers meet: coming closer would not part them.
	if (isBetween && !on.isLine && on.zoom < CLOSEST - 1) return "closer"
	const [near] = small
	const [land] = large
	return { pick: near && (!land || near.gap <= NEAR) ? near.id : land!.id }
}

/** How much closer a tap that hit several targets must bring the map. */
export function zoomToSplit(middles: readonly Point[], scale: number): number {
	const gaps = middles.flatMap(([x, y], i) =>
		middles.slice(i + 1).map(([a, b]) => Math.hypot(a - x, b - y) * scale),
	)
	const closest = Math.min(...gaps)
	return Math.min(STEP.most, Math.max(STEP.least, FINGER / closest))
}

/** The nearest point in the direction of an arrow key. */
export function towards<T>(
	from: Point,
	[dx, dy]: Point,
	targets: readonly { at: Point; target: T }[],
): T | null {
	let best: { target: T; cost: number } | null = null
	for (const { at, target } of targets) {
		const [x, y] = [at[0] - from[0], at[1] - from[1]]
		const ahead = x * dx + y * dy
		const aside = Math.abs(x * dy - y * dx)
		if (ahead <= 0 || aside > ahead * 1.6) continue
		const cost = ahead + 2 * aside
		if (!best || cost < best.cost) best = { target, cost }
	}
	return best?.target ?? null
}
