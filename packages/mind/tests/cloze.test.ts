import { describe, expect, it } from "vitest"
import { parseCloze } from "$src/deck/cloze"

describe("parseCloze", () => {
	it("splits a sentence around its marked blank", () => {
		expect(parseCloze("Olen {kaupassa}.")).toEqual({
			before: "Olen ",
			answer: "kaupassa",
			after: ".",
			plain: "Olen kaupassa.",
		})
	})

	it("accepts a blank at either end", () => {
		expect(parseCloze("{Hyvää} huomenta!")?.before).toBe("")
		expect(parseCloze("Puhun {suomea}")?.after).toBe("")
	})

	it.each([
		["no blank", "Olen kaupassa."],
		["two blanks", "{Olen} {kaupassa}."],
		["an empty blank", "Olen {}."],
		["an unclosed mark", "Olen {kaupassa."],
		["nested marks", "Olen {kau{pa}ssa}."],
	])("refuses %s", (_case, marked) => {
		expect(parseCloze(marked)).toBeNull()
	})
})
