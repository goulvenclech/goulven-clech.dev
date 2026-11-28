import { describe, expect, it } from "vitest"
import { columns } from "$src/columns"

const heights = (values: (number | null)[]) =>
	columns(values).bars.map((bar) => [bar.index, bar.height])

describe("columns", () => {
	it("scales every bar from zero to the tallest week", () => {
		expect(heights([10, 20, 40])).toEqual([
			[0, 15.5],
			[1, 31],
			[2, 62],
		])
	})

	it("keeps a stub for a counted zero, and no bar before counting began", () => {
		expect(heights([null, null, 0, 40])).toEqual([
			[2, 2],
			[3, 62],
		])
	})

	it("dots the baseline under the weeks before counting began", () => {
		expect(columns([null, null, 0, 40]).untracked).toBe(
			"M36.0 63.0 L108.0 63.0",
		)
		expect(columns([0, 40]).untracked).toBe("")
	})

	it("stands every bar on one baseline, evenly spaced", () => {
		const { bars } = columns([5, 10, 20, 40])
		const rounded = (value: number) => Number(value.toFixed(1))
		expect(bars.map((bar) => rounded(bar.y + bar.height))).toEqual([
			63, 63, 63, 63,
		])
		expect(bars.map((bar) => rounded(bar.x))).toEqual([
			14.4, 86.4, 158.4, 230.4,
		])
	})

	it("stubs every week when all counted weeks are zero", () => {
		expect(heights([null, 0, 0])).toEqual([
			[1, 2],
			[2, 2],
		])
	})
})
