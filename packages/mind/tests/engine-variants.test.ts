import { describe, expect, it } from "vitest"
import {
	chooseExercise,
	chooseRetry,
	WORDS_BETWEEN_SENTENCES,
} from "$src/engine/variants"
import { exercisesOf } from "./helpers/deck"

const pick = (
	tiers: readonly number[],
	{
		passes = 0,
		variants = [],
		key = "fi/kauppa:cloze",
	}: { passes?: number; variants?: string[]; key?: string } = {},
) =>
	chooseExercise(exercisesOf("kauppa", "cloze", tiers), {
		key,
		passes,
		variants,
	})

/** The variants a card goes through when every review is passed. */
function passedInARow(
	tiers: readonly number[],
	count: number,
	key?: string,
): string[] {
	const variants: string[] = []
	for (let passes = 0; passes < count; passes++)
		variants.push(pick(tiers, { passes, variants, key }).variant)
	return variants
}

describe("chooseExercise", () => {
	it("gives the same answer for the same history", () => {
		const history = { passes: 1, variants: ["v1"] }
		expect(pick([1, 1, 1, 1], history)).toEqual(pick([1, 1, 1, 1], history))
	})

	it("opens on the easiest tier", () => {
		for (let card = 0; card < 50; card++)
			expect(pick([1, 1, 2, 3], { key: `fi/note-${card}:cloze` }).tier).toBe(1)
	})

	it("opens one more tier with each pass", () => {
		const highest = (passes: number) =>
			Math.max(
				...Array.from(
					{ length: 50 },
					(_, card) =>
						pick([1, 1, 2, 2, 3, 3], { passes, key: `fi/note-${card}:cloze` })
							.tier,
				),
			)
		expect([0, 1, 2].map(highest)).toEqual([1, 2, 3])
	})

	it("does not open a tier for a failure", () => {
		expect(pick([1, 1, 2], { passes: 0, variants: ["v1"] }).variant).toBe("v2")
	})

	it.each([[[1, 1]], [[1, 1, 1]], [[1, 2]], [[1, 2, 3]], [[1, 1, 2, 3, 3]]])(
		"never repeats a variant twice in a row: tiers %j",
		(tiers) => {
			const variants = passedInARow(tiers, 30)
			for (let index = 1; index < variants.length; index++)
				expect(variants[index]).not.toBe(variants[index - 1])
		},
	)

	it("opens the next tier early rather than repeat the only easy variant", () => {
		expect(pick([1, 2, 3], { passes: 0, variants: ["v1"] }).variant).toBe("v2")
	})

	it("repeats the only variant there is", () => {
		expect(passedInARow([1], 3)).toEqual(["v1", "v1", "v1"])
	})

	it("goes through every variant before coming back to one", () => {
		for (let card = 0; card < 50; card++) {
			const variants = passedInARow([1, 1, 1, 2, 2], 5, `fi/note-${card}:cloze`)
			expect(new Set(variants).size).toBe(5)
		}
	})

	it("does not give every note the same variant", () => {
		const picked = Array.from(
			{ length: 50 },
			(_, card) => pick([1, 1, 1], { key: `fi/note-${card}:cloze` }).variant,
		)
		expect(new Set(picked).size).toBe(3)
	})

	it("copes with a variant that left the deck, and with no easy tier", () => {
		expect(pick([1], { variants: ["gone"] }).variant).toBe("v1")
		expect(pick([2, 3]).variant).toBe("v1")
	})
})

describe("a listen card", () => {
	const KEY = "fi/kauppa:listen"
	/** The word alone, then one sentence per extra tier. */
	const card = (sentences: number) =>
		exercisesOf("kauppa", "listen", [1, ...Array(sentences).fill(3)])
	const WORD = "v1"
	/** The variants of a card that is passed at every review. */
	function heardInARow(sentences: number, count: number): string[] {
		const variants: string[] = []
		for (let passes = 0; passes < count; passes++)
			variants.push(
				chooseExercise(card(sentences), { key: KEY, passes, variants }).variant,
			)
		return variants
	}

	it("plays the word alone until it was recognised twice", () => {
		expect(heardInARow(2, 2)).toEqual([WORD, WORD])
		expect(
			chooseExercise(card(2), {
				key: KEY,
				passes: 1,
				variants: [WORD, WORD, WORD],
			}).variant,
		).toBe(WORD)
	})

	it("then takes turns between a sentence and the word", () => {
		const heard = heardInARow(2, 10).slice(2)
		const turn = WORDS_BETWEEN_SENTENCES + 1
		for (const [at, variant] of heard.entries())
			expect(variant === WORD, `review ${at + 3}`).toBe(at % turn !== 0)
	})

	it("goes through all its sentences before it repeats one", () => {
		const sentences = heardInARow(3, 20).filter((variant) => variant !== WORD)
		expect(new Set(sentences.slice(0, 3)).size).toBe(3)
		expect(new Set(sentences.slice(3, 6)).size).toBe(3)
	})

	it("stays on the word when it has no sentence", () => {
		expect(new Set(heardInARow(0, 6))).toEqual(new Set([WORD]))
	})

	it("comes back as the word alone in the lesson where a sentence was missed", () => {
		const history = { key: KEY, passes: 2, variants: [WORD, WORD, "v2"] }
		expect(chooseRetry(card(2), history).variant).toBe(WORD)
	})
})

describe("chooseRetry", () => {
	it("asks a written card another way", () => {
		const exercises = exercisesOf("kauppa", "cloze", [1, 1])
		const history = { key: "fi/kauppa:cloze", passes: 0, variants: ["v1"] }
		expect(chooseRetry(exercises, history).variant).toBe("v2")
	})
})
