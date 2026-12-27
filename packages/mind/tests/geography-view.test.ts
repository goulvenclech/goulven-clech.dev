import { describe, expect, it } from "vitest"
import {
	around,
	clearest,
	closeUp,
	framed,
	held,
	landmarks,
	meantBy,
	reshaped,
	showing,
	spotsAlong,
	spotsAround,
	towards,
	zoomed,
	zoomToSplit,
	type Box,
	type Point,
} from "$src/map/view"

const whole: Box = { x: 0, y: 0, w: 2000, h: 1000 }

describe("a view of the map", () => {
	it("takes the shape of the screen around what it must show", () => {
		expect(around({ x: 100, y: 100, w: 100, h: 100 }, 2)).toEqual({
			x: 50,
			y: 100,
			w: 200,
			h: 100,
		})
	})

	it("moves no more than the points to show ask for", () => {
		const view = { x: 100, y: 100, w: 200, h: 100 }
		expect(showing(view, [[150, 150]], 10)).toEqual(view)
		// One below the window, one at its left edge.
		expect(
			showing(
				view,
				[
					[105, 150],
					[150, 230],
				],
				10,
			),
		).toEqual({ ...view, x: 95, y: 140 })
		// Too far apart for the window: it stands between them.
		expect(
			showing(
				view,
				[
					[100, 150],
					[400, 150],
				],
				10,
			),
		).toEqual({ ...view, x: 150 })
	})

	it("keeps the point under the finger in place", () => {
		const view = zoomed(whole, 2, [500, 250], whole)
		expect(view).toEqual({ x: 250, y: 125, w: 1000, h: 500 })
		expect((500 - view.x) / view.w).toBe(500 / whole.w)
		// At its closest, more zoom moves nothing.
		const closest = zoomed(whole, 99, [500, 250], whole)
		expect(zoomed(closest, 1.3, [510, 250], whole)).toEqual(closest)
	})

	it("shows the same again once a phone's keyboard has come and gone", () => {
		const view: Box = { x: 100, y: 100, w: 400, h: 200 }
		const typing = reshaped(view, 2.6)
		expect(typing.w / typing.h).toBeCloseTo(2.6)
		const back = reshaped(typing, 2)
		for (const side of ["x", "y", "w", "h"] as const)
			expect(back[side]).toBeCloseTo(view[side])
	})

	it("never leaves the map, nor grows past it", () => {
		expect(held({ x: -900, y: 0, w: 400, h: 200 }, whole).x).toBe(0)
		expect(held({ x: 0, y: 0, w: 9000, h: 4500 }, whole)).toEqual(whole)
		expect(held({ x: 0, y: 0, w: 1, h: 0.5 }, whole).w).toBeGreaterThan(100)
	})

	it("comes close enough to tell two places apart, not further", () => {
		const scale = 0.2
		const by = zoomToSplit(
			[
				[100, 100],
				[160, 100],
			],
			scale,
		)
		expect(60 * scale * by).toBeCloseTo(44)
		// Two on one spot would ask for an endless zoom.
		expect(
			zoomToSplit(
				[
					[1, 1],
					[1, 1],
				],
				scale,
			),
		).toBe(6)
	})

	it("shows a place up close, whatever its size and the window's shape", () => {
		const town: Box = { x: 1000, y: 500, w: 0, h: 0 }
		for (const ratio of [0.8, 1, 2.6]) {
			const { x, y, w, h } = closeUp(town, whole, ratio)
			expect(w / h).toBeCloseTo(ratio)
			expect([x + w / 2, y + h / 2]).toEqual([1000, 500])
			expect(w * h).toBeCloseTo(0.16 * whole.w * whole.h)
		}
		const wide = closeUp({ x: 0, y: 0, w: 1500, h: 100 }, whole, 1)
		expect(wide.w).toBeGreaterThan(1500)
	})

	it("asks to come closer when a tap could mean several places", () => {
		const hit = { gap: 0, isSmall: false, off: 0.4, isUnder: false }
		const land = { ...hit, id: "italy", isUnder: true }
		const town = { ...hit, id: "san-marino", gap: 9, isSmall: true }
		const isle = { ...town, id: "malta", gap: 4 }
		const far = { zoom: 1, isLine: false, isOnLand: true }
		const near = { ...far, zoom: 5 }
		const atSea = { ...near, isOnLand: false }
		expect(meantBy([], far)).toEqual({ pick: null })
		expect(meantBy([land], far)).toEqual({ pick: "italy" })
		expect(meantBy([land, town], far)).toBe("closer")
		expect(meantBy([land, town], near)).toEqual({ pick: "san-marino" })
		// Beside the small one, the tap was for the land around it.
		expect(meantBy([land, { ...town, gap: 20 }], near)).toEqual({
			pick: "italy",
		})
		// Inside a country, the one across the border is a mistake. Off a coast,
		// it could be either.
		const across = { ...hit, id: "austria", off: 0.1 }
		expect(meantBy([land, across], far)).toEqual({ pick: "italy" })
		expect(meantBy([{ ...land, isUnder: false }, across], atSea)).toBe("closer")
		expect(meantBy([across], atSea)).toEqual({ pick: "austria" })
		expect(meantBy([across], near)).toEqual({ pick: null })
		// Two that overlap: the one whose middle is nearest.
		const range = { ...land, id: "sierra" }
		const desert = { ...land, id: "sonoran", off: 0.1 }
		expect(meantBy([range, desert], near)).toEqual({ pick: "sonoran" })
		expect(meantBy([town, isle], near)).toBe("closer")
		// As close as the map gets, or where two rivers meet, it settles.
		expect(meantBy([town, isle], { ...near, zoom: 14 })).toEqual({
			pick: "malta",
		})
		expect(meantBy([town, isle], { ...near, isLine: true })).toEqual({
			pick: "malta",
		})
	})

	it("opens on the places to pick from, with some air, inside the map", () => {
		const map = { w: 1000, h: 800 }
		const some = [
			{ x: 0, y: 300, w: 100, h: 100 },
			{ x: 500, y: 400, w: 0, h: 0 },
		]
		expect(framed(some, map)).toEqual({ x: 0, y: 275, w: 525, h: 150 })
	})

	it("names a river beside it, on the map", () => {
		const room = { w: 300, h: 200 }
		const name = [80, 24] as const
		const river = Array.from({ length: 61 }, (_, i) => [i * 5, 100] as const)
		const [left, top] = clearest(
			spotsAlong(river, name, room),
			name,
			room,
			river,
		)
		expect(top + 24 < 100 || top > 100).toBe(true)
		expect(left).toBeGreaterThanOrEqual(0)
		expect(left + 80).toBeLessThanOrEqual(room.w)
	})

	it("names a place where the map has room, off what is marked", () => {
		const room = { w: 300, h: 120 }
		const name = [80, 24] as const
		const put = (box: Box, isBelow: boolean, ...others: Point[]) =>
			clearest(spotsAround(box, box.x + box.w / 2, name, isBelow), name, room, [
				...landmarks(box),
				...others,
			])
		const middle = { x: 140, y: 50, w: 20, h: 20 }
		expect(put(middle, false)).toEqual([110, 14])
		expect(put(middle, true)).toEqual([110, 82])
		// At the foot of the map: over it after all.
		expect(put({ ...middle, y: 90 }, true)).toEqual([110, 54])
		// Too tall for either: to its left, or to its right past a neighbour.
		const tall = { ...middle, y: 10, h: 100 }
		expect(put(tall, false)).toEqual([48, 48])
		expect(put(tall, false, [100, 60])).toEqual([172, 48])
	})

	it("steps to the place an arrow points at", () => {
		const targets = [
			{ at: [100, 0], target: "east" },
			{ at: [60, 90], target: "south" },
			{ at: [-50, 0], target: "west" },
		] as const
		expect(towards([0, 0], [1, 0], targets)).toBe("east")
		expect(towards([0, 0], [0, 1], targets)).toBe("south")
		expect(towards([0, 0], [0, -1], targets)).toBeNull()
	})
})
