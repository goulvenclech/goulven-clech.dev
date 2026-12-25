import { describe, expect, it } from "vitest"
import { compareSparing, correctionOf } from "$src/client/marks"
import { compareAnswer } from "$src/engine/answer"
import { fold } from "$src/spelling"

const correct = (typed: string, expected: string) =>
	correctionOf(typed, compareAnswer(typed, expected))

describe("correctionOf", () => {
	it("inserts a missing letter and underlines it in the answer", () => {
		expect(correct("tuli", "tuuli")).toEqual({
			wrote: [
				{ kind: "same", text: "tu" },
				{ kind: "insert", above: "u" },
				{ kind: "same", text: "li" },
			],
			answer: [
				{ text: "tu", corrected: false },
				{ text: "u", corrected: true },
				{ text: "li", corrected: false },
			],
		})
	})

	it("strikes a wrong letter under the right one", () => {
		expect(correct("sina", "sinä").wrote).toEqual([
			{ kind: "same", text: "sin" },
			{ kind: "strike", text: "a", above: "ä" },
		])
	})

	it("strikes a letter too many, which the answer leaves out", () => {
		const { wrote, answer } = correct("tuuulli", "tuuli")
		expect(wrote).toEqual([
			{ kind: "same", text: "tuu" },
			{ kind: "strike", text: "ul", above: "" },
			{ kind: "same", text: "li" },
		])
		expect(answer.map(({ text }) => text).join("")).toBe("tuuli")
	})

	it("strikes the whole answer when too much of it is wrong", () => {
		expect(correct("kauppa", "tuuli")).toEqual({
			wrote: [{ kind: "strike", text: "kauppa", above: "" }],
			answer: expect.not.arrayContaining([
				expect.objectContaining({ corrected: true }),
			]),
		})
	})

	it("strikes another word whole, whatever letters it shares", () => {
		const struck = (typed: string) => [
			{ kind: "strike", text: typed, above: "" },
		]
		expect(correct("kissa", "Onko sinulla nälkä?").wrote).toEqual(
			struck("kissa"),
		)
		expect(correct("voi", "milloin").wrote).toEqual(struck("voi"))
		expect(correct("koira", "Kissa on pöydällä.").wrote).toEqual(
			struck("koira"),
		)
		expect(correct("kaksi", "Yksi kahvi, kiitos.").wrote).toEqual(
			struck("kaksi"),
		)
	})

	it("keeps the marks of two letters swapped", () => {
		expect(correct("tuil", "tuli").wrote).toEqual([
			{ kind: "same", text: "tu" },
			{ kind: "strike", text: "il", above: "li" },
		])
	})

	it("keeps the marks of a short word with two slips", () => {
		expect(correct("hva", "hyvä").wrote).toEqual([
			{ kind: "same", text: "h" },
			{ kind: "insert", above: "y" },
			{ kind: "same", text: "v" },
			{ kind: "strike", text: "a", above: "ä" },
		])
		expect(correct("auta", "auttaa").wrote).toEqual([
			{ kind: "same", text: "aut" },
			{ kind: "insert", above: "ta" },
			{ kind: "same", text: "a" },
		])
	})

	it("keeps a word caught of a sentence with its first letter lost", () => {
		expect(correct("yvä", "Minusta se on hyvä.").wrote).toEqual([
			{ kind: "insert", above: "" },
			{ kind: "same", text: "yvä." },
		])
		expect(correct("ielä", "Anna ei ole vielä kotona.").wrote).toEqual([
			{ kind: "insert", above: "" },
			{ kind: "same", text: "ielä" },
			{ kind: "insert", above: "" },
			{ kind: "same", text: "." },
		])
	})

	it("strikes the last letters of a word, typed alone for a sentence", () => {
		expect(correct("lä", "Kissa nukkuu television päällä.").wrote).toEqual([
			{ kind: "strike", text: "lä", above: "" },
		])
	})

	it("keeps the marks of a sentence with a few letters off", () => {
		expect(correct("onko sinula nalka", "Onko sinulla nälkä?").wrote).toEqual([
			{ kind: "same", text: "Onko sinul" },
			{ kind: "insert", above: "l" },
			{ kind: "same", text: "a n" },
			{ kind: "strike", text: "a", above: "ä" },
			{ kind: "same", text: "lk" },
			{ kind: "strike", text: "a", above: "ä" },
			{ kind: "same", text: "?" },
		])
	})

	it("keeps the words that were caught of a sentence", () => {
		expect(correct("sinulla", "Onko sinulla nälkä?").wrote).toEqual([
			{ kind: "insert", above: "" },
			{ kind: "same", text: "sinulla" },
			{ kind: "insert", above: "" },
			{ kind: "same", text: "?" },
		])
		expect(correct("on", "Se on hyvä.").wrote).toEqual([
			{ kind: "insert", above: "Se " },
			{ kind: "same", text: "on" },
			{ kind: "insert", above: "" },
			{ kind: "same", text: "." },
		])
		expect(correct("minä kotona", "Minä olen kotona.").wrote).toEqual([
			{ kind: "same", text: "Minä " },
			{ kind: "insert", above: "" },
			{ kind: "same", text: "kotona." },
		])
	})

	it("keeps an unfinished sentence, its last mark included", () => {
		expect(correct("Kii", "Kiitos!").wrote).toEqual([
			{ kind: "same", text: "Kii" },
			{ kind: "insert", above: "tos" },
			{ kind: "same", text: "!" },
		])
		expect(correct("Hyvää ilt", "Hyvää iltaa!").wrote).toEqual([
			{ kind: "same", text: "Hyvää ilt" },
			{ kind: "insert", above: "aa" },
			{ kind: "same", text: "!" },
		])
	})

	it("keeps an unfinished answer: what is there is right", () => {
		expect(correct("tu", "tuuli").wrote).toEqual([
			{ kind: "same", text: "tu" },
			{ kind: "insert", above: "uli" },
		])
	})

	it("leaves long missing parts to the answer below", () => {
		expect(correct("Olen", "Olen kaupassa").wrote).toEqual([
			{ kind: "same", text: "Olen" },
			{ kind: "insert", above: "" },
		])
	})

	describe("with words either side may leave out", () => {
		const isOptional = (text: string) =>
			[",", "minä", "sinä", "me", "te"].includes(fold(text))
		const spare = (typed: string, expected: string) =>
			correctionOf(
				typed,
				compareSparing(typed, expected, isOptional),
				isOptional,
			)

		it("asks for none that was left out", () => {
			expect(spare("Ei kiitos", "Ei, kiitos")).toEqual({
				wrote: [
					{ kind: "same", text: "Ei" },
					{ kind: "same", text: " kiitos" },
				],
				answer: [
					{ text: "Ei", corrected: false },
					{ text: ",", corrected: false },
					{ text: " kiitos", corrected: false },
				],
			})
		})

		it("draws one that was written as it was", () => {
			const { wrote, answer } = spare("Minä menee", "Menen")
			expect(wrote).toEqual([
				{ kind: "same", text: "Minä " },
				{ kind: "same", text: "mene" },
				{ kind: "strike", text: "e", above: "n" },
			])
			expect(answer.map(({ text }) => text).join("")).toBe("Menen")
		})

		it("gives the capital to the word that opens what was written", () => {
			const { wrote, answer } = spare("menen kaupaan", "Minä menen kauppaan.")
			expect(wrote).toEqual([
				{ kind: "same", text: "Menen kaup" },
				{ kind: "insert", above: "p" },
				{ kind: "same", text: "aan." },
			])
			expect(answer.map(({ text }) => text).join("")).toBe(
				"Minä menen kauppaan.",
			)
			expect(answer.filter(({ corrected }) => corrected)).toEqual([
				{ text: "p", corrected: true },
			])
		})

		it.each([
			[
				"Voinko minä maksaa täälla kortilla",
				"Voinko maksaa täällä kortilla?",
				"minä ",
			],
			["Tänään me maksamme käteisella", "Tänään maksamme käteisellä.", "me "],
			[
				"Voitteko te tilata meille taksia",
				"Voitteko tilata meille taksin?",
				"te ",
			],
			["En pida minä talvesta", "En pidä talvesta.", "minä "],
		])(
			"keeps a written one whole beside a slip: %s",
			(typed, expected, word) => {
				const { wrote } = spare(typed, expected)
				expect(wrote).toContainEqual({ kind: "same", text: word })
				expect(wrote.filter(({ kind }) => kind !== "same")).toMatchObject([
					{ kind: "strike", text: "a" },
				])
			},
		)

		it("asks for none that was left out beside a slip", () => {
			const { wrote, answer } = spare(
				"Milloin synnyia",
				"Milloin sinä synnyit?",
			)
			expect(wrote).toEqual([
				{ kind: "same", text: "Milloin " },
				{ kind: "same", text: "synnyi" },
				{ kind: "strike", text: "a", above: "t" },
				{ kind: "same", text: "?" },
			])
			expect(answer.filter(({ corrected }) => corrected)).toEqual([
				{ text: "t", corrected: true },
			])
		})

		it("keeps one whole where the words around it are run together", () => {
			expect(compareSparing("ab minä cd", "abxyd", isOptional).diff).toEqual([
				{ kind: "same", text: "ab" },
				{ kind: "wrong", text: "x", typed: " " },
				{ kind: "extra", text: "minä " },
				{ kind: "wrong", text: "y", typed: "c" },
				{ kind: "same", text: "d" },
			])
		})

		it("keeps one that ends the sentence whole before its end", () => {
			expect(spare("Maksan huomena minä", "Maksan huomenna.").wrote).toEqual([
				{ kind: "same", text: "Maksan huomen" },
				{ kind: "insert", above: "n" },
				{ kind: "same", text: "a" },
				{ kind: "same", text: " minä" },
				{ kind: "same", text: "." },
			])
			expect(spare("Maksan huomena minä", "Maksan huomenna").wrote).toEqual([
				{ kind: "same", text: "Maksan huomen" },
				{ kind: "insert", above: "n" },
				{ kind: "same", text: "a" },
				{ kind: "same", text: " minä" },
			])
			const { wrote, answer } = spare("Mita teet", "Mitä teet sinä?")
			expect(wrote.filter(({ kind }) => kind !== "same")).toEqual([
				{ kind: "strike", text: "a", above: "ä" },
			])
			expect(answer).toEqual([
				{ text: "Mit", corrected: false },
				{ text: "ä", corrected: true },
				{ text: " teet", corrected: false },
				{ text: " sinä", corrected: false },
				{ text: "?", corrected: false },
			])
			// As a French hand types it, a space before the mark.
			expect(spare("Olen minä ?", "Olen.").wrote).toEqual([
				{ kind: "same", text: "Olen" },
				{ kind: "same", text: " minä" },
				{ kind: "same", text: "." },
			])
		})

		it("does not count them when it weighs how far the answer is", () => {
			const typed = "Joo kyllä minä olen tenäen oikeim ilainem ja varkea"
			const expected = "Joo, kyllä, minä olen tänään oikein iloinen ja virkeä."
			expect(correct(typed, expected).wrote).toHaveLength(1)
			expect(spare(typed, expected).wrote.length).toBeGreaterThan(1)
		})
	})
})
