import { describe, expect, it } from "vitest"
import { ANSWER_LINE, sizeClass, splitAsides } from "$src/client/typesetting"

describe("sizeClass", () => {
	it.each([
		["tuuli", ""],
		["kaksikymmentä", "is-long"],
		["Lähetä minulle viesti nyt!", "is-wrap"],
		[
			"Olen kaupassa. Bussi lähtee kahdenkymmenen minuutin kuluttua.",
			"is-wrap is-full",
		],
	])("sizes %s", (text, size) => {
		expect(sizeClass(text)).toBe(size)
	})

	it("wraps big answers sooner than prompts", () => {
		const phrase = "Hyvää huomenta kaikille"
		expect(sizeClass(phrase.slice(0, 18))).toBe("is-long")
		expect(sizeClass(phrase.slice(0, 18), ANSWER_LINE)).toBe("is-wrap")
	})
})

describe("splitAsides", () => {
	it("sets bracketed notes apart, wherever they are", () => {
		expect(splitAsides("you (singular)")).toEqual([
			{ text: "you ", aside: false },
			{ text: "(singular)", aside: true },
		])
		expect(splitAsides("(formal) you")).toEqual([
			{ text: "(formal)", aside: true },
			{ text: " you", aside: false },
		])
		expect(splitAsides("wind")).toEqual([{ text: "wind", aside: false }])
	})
})
