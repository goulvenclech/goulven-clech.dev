import { describe, expect, it } from "vitest"
import {
	chooseExercise,
	chooseRetry,
	isSentenceVariant,
	WORDS_BETWEEN_SENTENCES,
} from "$src/engine/variants"
import { exercisesOf, sentencesOf } from "./helpers/deck"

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

describe("a gap card with sentences to write whole", () => {
	const KEY = "fi/kauppa:cloze"
	const card = (...tiers: number[]) => [
		...exercisesOf("kauppa", "cloze", [1, 1]),
		...sentencesOf("kauppa", tiers),
	]
	const isWhole = (variant: string) => variant.startsWith("w")
	function writtenInARow(tiers: number[], count: number): string[] {
		const variants: string[] = []
		for (let passes = 0; passes < count; passes++)
			variants.push(
				chooseExercise(card(...tiers), { key: KEY, passes, variants }).variant,
			)
		return variants
	}

	it("asks for the word alone until the gap was filled twice", () => {
		expect(writtenInARow([3, 3], 2).some(isWhole)).toBe(false)
	})

	it("then asks for a sentence one review in two", () => {
		const written = writtenInARow([3, 3], 12).slice(2)
		for (const [at, variant] of written.entries())
			expect(isWhole(variant), `review ${at + 3}`).toBe(at % 2 === 0)
	})

	it("keeps a higher tier of sentences for one more pass", () => {
		expect(writtenInARow([3, 4], 3)).toEqual([
			expect.stringMatching(/^v/),
			expect.stringMatching(/^v/),
			"w1",
		])
		const later = writtenInARow([3, 4], 9).filter(isWhole)
		expect(new Set(later)).toEqual(new Set(["w1", "w2"]))
	})

	it("asks for a sentence from its words before from the English alone", () => {
		const [words, english] = sentencesOf("kauppa", [3, 4])
		const twice = [
			...exercisesOf("kauppa", "cloze", [1, 1]),
			{ ...words, whole: { ...words.whole, given: ["olla", "kauppa", "nyt"] } },
			english,
		]
		// A card passed many times before it had sentences.
		for (const reviews of [4, 6, 8, 10, 12, 14]) {
			const variants = Array.from(
				{ length: reviews },
				(_, at) => `v${1 + (at % 2)}`,
			)
			const history = { key: KEY, passes: reviews, variants }
			expect(chooseExercise(twice, history).variant, `${reviews}`).toBe("w1")
			const next = { ...history, variants: [...variants, "w1", "v1"] }
			expect(chooseExercise(twice, next).variant, `${reviews}`).toBe("w2")
		}
	})

	it("waits for the tier of its only sentence", () => {
		expect(writtenInARow([4], 4).map(isWhole)).toEqual([
			false,
			false,
			false,
			true,
		])
	})

	it("comes back as a gap in the lesson where anything was missed", () => {
		const missedSentence = { key: KEY, passes: 2, variants: ["v1", "v2", "w1"] }
		expect(isWhole(chooseRetry(card(3), missedSentence).variant)).toBe(false)
		// A gap missed when a sentence was next in turn.
		const missedGap = {
			key: KEY,
			passes: 3,
			variants: ["v1", "v2", "w1", "v1"],
		}
		expect(chooseRetry(card(3), missedGap).variant).toBe("v2")
	})

	it("asks for the sentence again the day after it was missed", () => {
		const history = { key: KEY, passes: 3, variants: ["v1", "v2", "w1", "v1"] }
		expect(chooseExercise(card(3), history).variant).toBe("w1")
	})
})

describe("chooseRetry", () => {
	it("asks a written card another way", () => {
		const exercises = exercisesOf("kauppa", "cloze", [1, 1])
		const history = { key: "fi/kauppa:cloze", passes: 0, variants: ["v1"] }
		expect(chooseRetry(exercises, history).variant).toBe("v2")
	})
})

describe("isSentenceVariant", () => {
	it("tells a sentence from the word alone, heard or written", () => {
		const listen = exercisesOf("kauppa", "listen", [1, 3])
		expect(isSentenceVariant(listen, "v1")).toBe(false)
		expect(isSentenceVariant(listen, "v2")).toBe(true)
		const gap = [
			...exercisesOf("kauppa", "cloze", [1, 2]),
			...sentencesOf("kauppa", [3]),
		]
		expect(isSentenceVariant(gap, "v2")).toBe(false)
		expect(isSentenceVariant(gap, "w1")).toBe(true)
	})
})
