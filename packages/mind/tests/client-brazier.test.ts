// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { brazier } from "$src/client/brazier"
import { flame, type Change } from "$src/client/brazier/flame"
import { smoke } from "$src/client/brazier/smoke"
import { whileOnScreen } from "$src/client/brazier/whileOnScreen"
import { createHome } from "$src/client/homeView"
import type { FlameState } from "$src/engine"

const STATES: readonly FlameState[] = ["full", "weakened", "embers", "out"]
const changes = STATES.flatMap((from) =>
	STATES.map((state) => [from, state] as const),
)
const frame = (seconds: number, state: FlameState, change?: Change) => ({
	...flame(seconds, state, change),
	smoke: smoke(seconds, state, change),
})
const NOTHING = { body: "", core: "", smoke: "" }

/** The numbers of a path that sit at `offset`: 0 for x, 1 for y. */
const along = (path: string, offset: 0 | 1) =>
	path
		.match(/-?[\d.]+/g)!
		.flatMap((value, index) => (index % 2 === offset ? [Number(value)] : []))

describe("a change of fire", () => {
	it.each(changes)("starts exactly from %s, and ends as %s", (from, state) => {
		const change = { from, at: 7.3 }
		expect(frame(7.3, state, change)).toEqual(frame(7.3, from))
		expect(frame(27, state, change)).toEqual(frame(27, state))
	})

	it("lets the last flame die on its own coal", () => {
		for (let seconds = 0; seconds < 0.6; seconds += 1 / 60) {
			const { body } = flame(seconds, "embers", {
				from: "weakened",
				at: 0,
			})
			if (body) expect(Math.max(...along(body, 0))).toBeLessThan(115)
		}
	})

	it("goes out for good", () => {
		for (const from of STATES)
			expect(frame(3, "out", { from, at: 0 })).toEqual(NOTHING)
	})
})

describe("the smoke", () => {
	it("never leaves the embers bare", () => {
		for (let seconds = 0; seconds < 120; seconds += 0.1)
			expect(smoke(seconds, "embers")).not.toBe("")
	})

	it("has to rise again after the last flame", () => {
		const top = (seconds: number) =>
			Math.min(
				...along(smoke(seconds, "embers", { from: "weakened", at: 0 }), 1),
			)
		expect(top(1)).toBeGreaterThan(top(2))
		expect(top(2)).toBeGreaterThan(top(3))
	})
})

describe("drawing on screen", () => {
	let frames: Map<number, FrameRequestCallback>
	let see: (isIntersecting: boolean) => void
	const disconnect = vi.fn()
	const tick = (now: number) => {
		const due = [...frames.values()]
		frames.clear()
		for (const callback of due) callback(now)
	}
	beforeEach(() => {
		frames = new Map()
		let last = 0
		vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
			frames.set(++last, callback)
			return last
		})
		vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id))
		vi.stubGlobal(
			"IntersectionObserver",
			class {
				disconnect = disconnect
				observe = () => {}
				constructor(notify: (entries: { isIntersecting: boolean }[]) => void) {
					see = (isIntersecting) => notify([{ isIntersecting }])
				}
			},
		)
	})
	afterEach(() => {
		vi.unstubAllGlobals()
		disconnect.mockReset()
	})

	it("holds off screen, and lets go once removed", () => {
		const element = document.body.appendChild(document.createElement("div"))
		const draw = vi.fn(() => true)
		whileOnScreen(element, draw)
		see(true)
		tick(1000)
		tick(1500)
		expect(draw.mock.calls).toEqual([[1000], [1500]])

		see(false)
		expect(frames.size).toBe(0)
		expect(disconnect).not.toHaveBeenCalled()
		see(true)
		expect(frames.size).toBe(1)

		element.remove()
		see(false)
		expect(frames.size).toBe(0)
		expect(disconnect).toHaveBeenCalledOnce()
	})

	const paths = (element: Element) =>
		[".bz-fire", ".bz-core", ".bz-smoke"].map((part) =>
			element.querySelector(part)!.getAttribute("d"),
		)

	it("plays a change that came in the night once someone looks", () => {
		const element = brazier("embers", { from: "weakened" })
		const morning = performance.now() + 8 * 3_600_000
		see(true)
		tick(morning)
		const [fire, , smoke] = paths(element)
		expect(fire).not.toBe("")
		expect(smoke).toBe("")
		tick(morning + 3000)
		const [fireLater, , smokeLater] = paths(element)
		expect(fireLater).toBe("")
		expect(smokeLater).not.toBe("")
	})

	it("carries on from the very shape that home showed", () => {
		const home = createHome({
			onOpen: () => {},
			onReload: () => {},
			onPassword: () => {},
		})
		const now = performance.now() + 5000
		home.update({ model: { fire: "weakened", packs: [] }, notice: null })
		see(true)
		tick(now)
		const before = paths(home.element)
		// A new day, then at once the lesson that another device did.
		for (const fire of ["embers", "full"] as const) {
			home.update({ model: { fire, packs: [] }, notice: null })
			see(true)
			tick(now)
			expect(paths(home.element)).toEqual(before)
		}
	})

	it("rests once the fire is out", () => {
		const now = performance.now()
		brazier("out", { from: "embers" })
		see(true)
		tick(now)
		expect(frames.size).toBe(1)
		tick(now + 5000)
		expect(frames.size).toBe(0)
		expect(disconnect).toHaveBeenCalledOnce()
	})
})
