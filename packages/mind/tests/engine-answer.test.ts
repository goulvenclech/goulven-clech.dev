import { describe, expect, it } from "vitest"
import { compareAnswer } from "$src/engine/answer"

const isCorrect = (typed: string, expected: string) =>
	compareAnswer(typed, expected).correct

describe("strict comparison", () => {
	it.each([
		["tuli", "tuuli"],
		["tuli", "tulli"],
		["tuuli", "tuli"],
		["talo", "tälö"],
		["paiva", "päivä"],
		["kaupasa", "kaupassa"],
		["hyvää huomenta", "hyvää päivää"],
		["hyvääpäivää", "hyvää päivää"],
		["kiitos hyvää", "kiitos, hyvää"],
		["", "tuli"],
		["  . ", "tuli"],
	])("refuses %j for %j", (typed, expected) => {
		expect(isCorrect(typed, expected)).toBe(false)
	})

	it.each([
		["the same text", "tuuli", "tuuli"],
		["a phone's capital letter", "Tuuli", "tuuli"],
		["a capital with a diacritic", "ÄITI", "äiti"],
		["spaces around and inside", "  hyvää   päivää ", "Hyvää päivää"],
		["a non-breaking space", "hyvää\u00a0päivää", "hyvää päivää"],
		["a missing full stop", "olen kaupassa", "Olen kaupassa."],
		["a missing question mark", "mitä kuuluu", "Mitä kuuluu?"],
		["a French space before it", "Mitä kuuluu ?", "Mitä kuuluu?"],
		["punctuation nobody asked for", "tuuli!", "tuuli"],
		["decomposed diacritics", "a\u0308iti", "äiti"],
		["a phone's curly apostrophe", "vaa’an", "vaa'an"],
	])("accepts %s", (_case, typed, expected) => {
		expect(isCorrect(typed, expected)).toBe(true)
	})
})

describe("diff", () => {
	const diff = (typed: string, expected: string) =>
		compareAnswer(typed, expected).diff

	it("shows one missing letter", () => {
		expect(diff("tuli", "tuuli")).toEqual([
			{ kind: "same", text: "tu" },
			{ kind: "missing", text: "u" },
			{ kind: "same", text: "li" },
		])
	})

	it("keeps a word typed alone whole against its sentence", () => {
		expect(diff("koira", "Onko sinulla koira?")).toEqual([
			{ kind: "missing", text: "Onko sinulla " },
			{ kind: "same", text: "koira?" },
		])
		expect(diff("minä kotona", "Minä olen kotona.")).toEqual([
			{ kind: "same", text: "Minä " },
			{ kind: "missing", text: "olen " },
			{ kind: "same", text: "kotona." },
		])
	})

	it("shows a wrong letter, with both spellings", () => {
		expect(diff("a", "ä")).toEqual([{ kind: "wrong", text: "ä", typed: "a" }])
		expect(diff("paiva", "päivä")).toEqual([
			{ kind: "same", text: "p" },
			{ kind: "wrong", text: "ä", typed: "a" },
			{ kind: "same", text: "iv" },
			{ kind: "wrong", text: "ä", typed: "a" },
		])
	})

	it("shows a letter too many", () => {
		expect(diff("kauppassa", "kaupassa")).toEqual([
			{ kind: "same", text: "kaup" },
			{ kind: "extra", text: "p" },
			{ kind: "same", text: "assa" },
		])
	})

	it("merges neighbouring letters of one kind", () => {
		expect(diff("talo", "talossa")).toEqual([
			{ kind: "same", text: "talo" },
			{ kind: "missing", text: "ssa" },
		])
		expect(diff("", "tuli")).toEqual([{ kind: "missing", text: "tuli" }])
	})

	it("spells what was right the canonical way", () => {
		expect(diff("olen kaupasa", "Olen kaupassa.")).toEqual([
			{ kind: "same", text: "Olen kaupas" },
			{ kind: "missing", text: "s" },
			{ kind: "same", text: "a." },
		])
		expect(diff("MITÄ KUULUU", "Mitä kuuluu?")).toEqual([
			{ kind: "same", text: "Mitä kuuluu?" },
		])
	})

	it.each([
		["tuli", "tuuli"],
		["kauppassa", "kaupassa"],
		["hyvaa paivaa", "Hyvää päivää!"],
		["xyz", "Olen kotona."],
		["", "a"],
	])("always adds up to both spellings: %j, %j", (typed, expected) => {
		const parts = diff(typed, expected)
		const canonical = parts
			.map((part) => (part.kind === "extra" ? "" : part.text))
			.join("")
		const written = parts
			.map((part) =>
				part.kind === "wrong"
					? part.typed
					: part.kind === "missing"
						? ""
						: part.text,
			)
			.join("")
			.toLowerCase()
			.replace(/[.!?]+$/, "")
		expect(canonical).toBe(expected)
		expect(written).toBe(typed.toLowerCase())
	})
})
