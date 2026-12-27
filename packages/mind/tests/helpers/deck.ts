import type { FinnishDeck } from "$src/deck/compiled"
import {
	isGrown,
	type CardType,
	type FinnishExercise,
	type GrownExercise,
	type Judge,
} from "$src/deck/exercise"

/** One exercise per tier listed, named `v1`, `v2`… in that order. */
export function exercisesOf(
	noteId: string,
	type: CardType,
	tiers: readonly number[] = [1],
): FinnishExercise[] {
	return tiers.map((tier, index): FinnishExercise => {
		const base = { noteId, variant: `v${index + 1}`, tier }
		if (type === "listen")
			return { ...base, type, audio: "/a.m4a", fi: noteId, en: "word" }
		if (type === "write") return { ...base, type, en: "word", answer: noteId }
		return {
			...base,
			type: "cloze",
			before: "Olen ",
			after: ".",
			answer: noteId,
			en: "sentence",
		}
	})
}

/** One blank per count of words listed, in the sentences `v1`, `v2`… */
export function grownOf(
	noteId: string,
	counts: readonly number[],
): GrownExercise[] {
	return counts.map((count, index) => ({
		noteId,
		type: "cloze",
		variant: `v${index + 1}.0-${count - 1}`,
		tier: count,
		before: "",
		answer: [noteId, ...Array(count - 1).fill("nyt")].join(" "),
		after: ".",
		en: "sentence",
		own: noteId,
	}))
}

/** Notes `note-1`… ranked in that order; `noteId` is also the typed answer. */
export function deckOf(
	size: number,
	tiers: Partial<Record<CardType | "grown", readonly number[]>> = {},
	id = "fi",
): FinnishDeck {
	const notes = Array.from({ length: size }, (_, index) => ({
		id: `note-${index + 1}`,
		rank: index + 1,
		types: ["listen", "write", "cloze"] as const,
		introduced: ["listen"] as const,
	}))
	return {
		id,
		title: "Pack",
		notes,
		places: new Map(),
		exercises: (noteId, type) => [
			...exercisesOf(noteId, type, tiers[type]),
			...(type === "cloze" ? grownOf(noteId, tiers.grown ?? []) : []),
		],
		explain: () => null,
		judge: () => ({ verdict: "exact" }),
	}
}

export const asRead: Judge = (_typed, exercise) =>
	isGrown(exercise) ? { verdict: "exact" } : null
