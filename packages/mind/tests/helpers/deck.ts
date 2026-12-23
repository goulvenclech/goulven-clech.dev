import type { CardType, Deck, Exercise } from "$src/deck/exercise"

/** One exercise per tier listed, named `v1`, `v2`… in that order. */
export function exercisesOf(
	noteId: string,
	type: CardType,
	tiers: readonly number[] = [1],
): Exercise[] {
	return tiers.map((tier, index): Exercise => {
		const base = { noteId, variant: `v${index + 1}`, tier }
		if (type === "listen")
			return { ...base, type, audio: "/a.m4a", fi: noteId, fr: "mot" }
		if (type === "write") return { ...base, type, fr: "mot", answer: noteId }
		return {
			...base,
			type,
			before: "Olen ",
			after: ".",
			answer: noteId,
			fr: "phrase",
		}
	})
}

/** Notes `note-1`… ranked in that order; `noteId` is also the typed answer. */
export function deckOf(
	size: number,
	tiers: Partial<Record<CardType, readonly number[]>> = {},
): Deck {
	const notes = Array.from({ length: size }, (_, index) => ({
		id: `note-${index + 1}`,
		kind: "word" as const,
		fi: `note-${index + 1}`,
		fr: "mot",
		rank: index + 1,
	}))
	return {
		id: "fi",
		notes,
		exercises: (noteId, type) => exercisesOf(noteId, type, tiers[type]),
	}
}
