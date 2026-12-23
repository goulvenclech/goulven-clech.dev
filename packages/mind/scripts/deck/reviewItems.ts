import { createHash } from "node:crypto"
import { clozeOf, compileGenerator, lemmaOf } from "../../src/deck/compile.ts"
import { generatedClozes } from "../../src/deck/compiled.ts"
import type { DeckSources } from "../../src/deck/schema.ts"

/** Correct natural Finnish first, then a French that says the same thing. */
export const REVIEW_PASSES = ["finnish", "french"] as const
export type ReviewPass = (typeof REVIEW_PASSES)[number]

/** Item → hash of the text its reviewer approved. */
export type ReviewRecord = Record<ReviewPass, Record<string, string>>

export interface ReviewItem {
	key: string
	/** Of the text and the pass: an approval is worth nothing in the other. */
	hash: string
	/** All a reviewer needs to judge the item. */
	text: string
}

/** One item per note, and one per pattern with everything it produces. */
export function reviewItems(deck: DeckSources, pass: ReviewPass): ReviewItem[] {
	return [...noteItems(deck), ...patternItems(deck)].map(({ key, text }) => ({
		key,
		hash: createHash("sha256")
			.update(`${pass}\n${text}`)
			.digest("hex")
			.slice(0, 12),
		text,
	}))
}

export function pendingReviews(
	deck: DeckSources,
	record: ReviewRecord,
	pass: ReviewPass,
): ReviewItem[] {
	return reviewItems(deck, pass).filter(
		({ key, hash }) => record[pass][key] !== hash,
	)
}

function noteItems({ notes }: DeckSources): Omit<ReviewItem, "hash">[] {
	return notes.map((note) => ({
		key: note.id,
		text: [
			`${note.kind}: ${note.fi} = ${note.fr}`,
			...note.sentences.map((sentence) => {
				const reading = `${lemmaOf(note, sentence)}, ${sentence.form}`
				return `${sentence.id}: ${sentence.fi} [${clozeOf(sentence).answer}: ${reading}] = ${sentence.fr}`
			}),
		].join("\n"),
	}))
}

function patternItems(deck: DeckSources): Omit<ReviewItem, "hash">[] {
	const generator = compileGenerator(deck)
	return deck.patterns.map((pattern) => {
		const alone = {
			...generator,
			patterns: generator.patterns.filter(({ id }) => id === pattern.id),
		}
		return {
			key: `pattern:${pattern.id}`,
			text: [
				`pattern: ${pattern.fi} = ${pattern.fr}`,
				...deck.notes
					.flatMap((note) => generatedClozes(alone, note.id))
					.map(
						({ before, answer, after, hint, fr }) =>
							`${before}{${answer}}${after}${hint ? ` [${hint}]` : ""} = ${fr}`,
					),
			].join("\n"),
		}
	})
}
