import { describe, expect, it } from "vitest"
import { correctionOf } from "$src/client/marks"
import { compareAnswer } from "$src/engine/answer"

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
		expect(wrote.filter(({ kind }) => kind === "strike")).toHaveLength(2)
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
})
