import type { CompiledNote, CompiledSentence } from "./compiled.ts"
import type { GrownExercise, Passed } from "./exercise.ts"
import { formKey } from "./formName.ts"

/**
 * The blank of a sentence, which grows. It opens on the card's own word and
 * takes in the words beside it once the learner can write them, up to the
 * whole sentence. There is always one blank, so nothing on the card says how
 * many words it holds.
 */

/**
 * Past it, some blanks are wider than a phone. The sentence is then asked
 * whole, in a field that wraps, once every word is known.
 */
const LONGEST_BLANK = 25

/**
 * Up to December 2026 a sentence was asked whole or not at all. Four words is
 * what most sentences have.
 */
const OLD_WHOLE = /^(?:words|whole)\.(.+)$/
const OLD_WHOLE_WORDS = 4
/** `s1.0-2`: sentence `s1`, from its first word to its third. */
const GROWN = /^(.+)\.(\d+)-(\d+)$/

/** The sentence a review was about, whatever its blank held. */
export const sentenceOf = (variant: string): string =>
	(GROWN.exec(variant) ?? OLD_WHOLE.exec(variant))?.[1] ?? variant

/** How many words a review asked for. */
export function wordsAsked(variant: string): number {
	const [, , first, last] = GROWN.exec(variant) ?? []
	if (last) return Number(last) - Number(first) + 1
	return OLD_WHOLE.test(variant) ? OLD_WHOLE_WORDS : 1
}

/** What a learner can write: words by their note, and forms of any word. */
export interface Known {
	notes: ReadonlySet<string>
	forms: ReadonlySet<string>
}

/**
 * A word is known once it was written from its English, or passed its last card
 * when it has no such card, and a form once a sentence of any note asked for it.
 * What is missed later is asked again by its own cards. The gaps made from
 * patterns are left out: each of their forms has a sentence too.
 */
export function knownFrom(
	passed: Iterable<Passed>,
	notes: ReadonlyMap<string, CompiledNote>,
): Known {
	const known = { notes: new Set<string>(), forms: new Set<string>() }
	for (const { note: id, type, variant } of passed) {
		const note = notes.get(id)
		if (!note) continue
		if (type === (note.types.includes("write") ? "write" : note.types.at(-1)))
			known.notes.add(id)
		if (type !== "cloze") continue
		const sentence = note.sentences.find(
			(sentence) => sentence.id === sentenceOf(variant),
		)
		if (sentence) known.forms.add(formKey(sentence.form))
	}
	return known
}

/** The longer blanks a sentence has for this learner, a word more each time. */
export function grownBlanks(
	noteId: string,
	sentence: CompiledSentence,
	known: Known,
): GrownExercise[] {
	const { id, form: _form, words, hint, ...shown } = sentence
	const { before, answer, after } = sentence
	const spelled = `${before}${answer}${after}`.split(" ")
	const isKnown = (at: number): boolean => {
		const word = words[at]
		if (!word) return false
		return (
			(!word.note || known.notes.has(word.note)) &&
			(!word.forms || word.forms.some((form) => known.forms.has(form)))
		)
	}
	let first = before.split(" ").length - 1
	let last = first
	const blanks: GrownExercise[] = []
	const add = () => {
		const isWhole = last - first === spelled.length - 1
		const asked = spelled.slice(first, last + 1).join(" ")
		// What ends the last word stays outside the blank.
		const end = isWhole ? "" : (/[.,!?:]+$/.exec(asked)?.[0] ?? "")
		const blank = asked.slice(0, asked.length - end.length)
		if (!isWhole && blank.length > LONGEST_BLANK) return
		blanks.push({
			...shown,
			type: "cloze",
			noteId,
			variant: `${id}.${first}-${last}`,
			tier: 1 + last - first,
			before: spelled
				.slice(0, first)
				.map((word) => `${word} `)
				.join(""),
			answer: blank,
			after:
				end +
				spelled
					.slice(last + 1)
					.map((word) => ` ${word}`)
					.join(""),
			...(!isWhole && { hint }),
			own: answer,
		})
	}
	while (isKnown(last + 1) || isKnown(first - 1)) {
		if (isKnown(last + 1)) {
			last++
			add()
		}
		if (isKnown(first - 1)) {
			first--
			add()
		}
	}
	return blanks
}
