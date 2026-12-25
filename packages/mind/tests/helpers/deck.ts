import type {
	CardType,
	Deck,
	Exercise,
	SentenceExercise,
} from "$src/deck/exercise"

/** One exercise per tier listed, named `v1`, `v2`… in that order. */
export function exercisesOf(
	noteId: string,
	type: CardType,
	tiers: readonly number[] = [1],
): Exercise[] {
	return tiers.map((tier, index): Exercise => {
		const base = { noteId, variant: `v${index + 1}`, tier }
		if (type === "listen")
			return { ...base, type, audio: "/a.m4a", fi: noteId, en: "word" }
		if (type === "write") return { ...base, type, en: "word", answer: noteId }
		return {
			...base,
			type,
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
): Deck {
	const notes = Array.from({ length: size }, (_, index) => ({
		id: `note-${index + 1}`,
		kind: "word" as const,
		fi: `note-${index + 1}`,
		en: "word",
		rank: index + 1,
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
		judge: asRead,
	}
}

export const asRead: Deck["judge"] = () => ({ verdict: "exact" })
