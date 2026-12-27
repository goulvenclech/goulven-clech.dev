import { createHash } from "node:crypto"
import {
	clozeOf,
	compileGenerator,
	lemmaOf,
	questionOf,
} from "../../src/deck/compile.ts"
import { generatedClozes } from "../../src/deck/compiled.ts"
import type { DeckSources } from "../../src/deck/schema.ts"

/**
 * `finnish`: the Finnish alone is correct and natural. `english`: the English
 * says the same thing, and with its cue leaves one right answer to write.
 */
export const REVIEW_PASSES = ["finnish", "english"] as const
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
	const gloss: Gloss = (en, cue) =>
		pass === "english" ? ` = ${en}${cue ? ` [cue: ${cue}]` : ""}` : ""
	return [...noteItems(deck, gloss), ...patternItems(deck, gloss)].map(
		({ key, text }) => ({
			key,
			hash: createHash("sha256")
				.update(`${pass}\n${text}`)
				.digest("hex")
				.slice(0, 12),
			text,
		}),
	)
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

type Gloss = (en: string, cue?: string) => string

function noteItems(
	deck: DeckSources,
	gloss: Gloss,
): Omit<ReviewItem, "hash">[] {
	return deck.notes.map((note) => {
		const question = questionOf(note, deck)
		const picture = deck.pictures.find((one) => one.note === note.id)
		const shown = picture && gloss(picture.alt)
		return {
			key: note.id,
			text: [
				`${note.kind}: ${note.fi}${gloss(note.en, note.cue)}`,
				...(question ? [`map: ${question}`] : []),
				...(shown ? [`photo${shown}`] : []),
				...note.sentences.map((sentence) => {
					const reading = `${lemmaOf(note, sentence)}, ${sentence.form}`
					return `${sentence.id}: ${sentence.fi} [${clozeOf(sentence).answer}: ${reading}]${gloss(sentence.en, sentence.cue)}`
				}),
			].join("\n"),
		}
	})
}

function patternItems(
	deck: DeckSources,
	gloss: Gloss,
): Omit<ReviewItem, "hash">[] {
	const generator = compileGenerator(deck)
	return deck.patterns.map((pattern) => {
		const alone = {
			...generator,
			patterns: generator.patterns.filter(({ id }) => id === pattern.id),
		}
		return {
			key: `pattern:${pattern.id}`,
			text: [
				`pattern: ${pattern.fi}${gloss(pattern.en)}`,
				...deck.notes
					.flatMap((note) => generatedClozes(alone, note.id))
					.map(
						({ before, answer, after, hint, en }) =>
							`${before}{${answer}}${after}${hint ? ` [${hint}]` : ""}${gloss(en)}`,
					),
			].join("\n"),
		}
	})
}
