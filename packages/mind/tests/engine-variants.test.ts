import { describe, expect, it } from "vitest"
import { chooseExercise } from "$src/engine/variants"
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
