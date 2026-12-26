import type { FinnishDeck } from "$src/deck/compiled"
import {
	isWholeSentence,
	type CardType,
	type FinnishExercise,
	type Judge,
	type SentenceExercise,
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

export function sentencesOf(
	noteId: string,
	tiers: readonly number[],
): SentenceExercise[] {
	return tiers.map((tier, index) => ({
		noteId,
		type: "cloze",
		variant: `w${index + 1}`,
		tier,
		before: "",
		answer: `Olen ${noteId} nyt.`,
		after: "",
		en: "sentence",
		whole: { gap: "v1", word: noteId },
	}))
}

/** Notes `note-1`… ranked in that order; `noteId` is also the typed answer. */
export function deckOf(
	size: number,
	tiers: Partial<Record<CardType | "whole", readonly number[]>> = {},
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
		exercises: (noteId, type) => [
			...exercisesOf(noteId, type, tiers[type]),
			...(type === "cloze" ? sentencesOf(noteId, tiers.whole ?? []) : []),
		],
		explain: () => null,
		judge: () => ({ verdict: "exact" }),
	}
}

export const asRead: Judge = (_typed, exercise) =>
	isWholeSentence(exercise) ? { verdict: "exact" } : null
