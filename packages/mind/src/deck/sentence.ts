import type { CompiledNote, CompiledSentence } from "./compiled.ts"
import type { Explanation, Judgement, SentenceExercise } from "./exercise.ts"
import { inGap, written, wordsOf, type Index } from "./explain.ts"
import { fold } from "../spelling.ts"

/** A whole sentence to write, as the top tier of a note's gap card. */

/** A sentence is written once its gap was filled twice: first from its words. */
const GIVEN_WORDS_TIER = 3
/** Then from its English alone. */
const ENGLISH_TIER = 4

const plainOf = ({ before, answer, after }: CompiledSentence): string =>
	`${before}${answer}${after}`

const words = (text: string): string[] => wordsOf(fold(text))

/**
 * Only a sentence whose every word is asked somewhere in the deck, in that
 * form: the others hold a form no card ever taught.
 */
export function sentenceCards(
	note: CompiledNote,
	index: Index,
): SentenceExercise[] {
	return note.sentences.flatMap((sentence) => {
		const said = words(plainOf(sentence))
		// A gap that is the sentence already asks for all of it.
		if (said.length === words(sentence.answer).length) return []
		if (!said.every((word) => index.asked.has(word))) return []
		const { id, form: _form, hint: _hint, given, ...shown } = sentence
		const card = (variant: string, tier: number) => ({
			...shown,
			type: "cloze" as const,
			noteId: note.id,
			variant: `${variant}.${id}`,
			tier,
			before: "",
			answer: plainOf(sentence),
			after: "",
		})
		const whole = { gap: id, word: sentence.answer }
		return [
			...(given
				? [{ ...card("words", GIVEN_WORDS_TIER), whole: { ...whole, given } }]
				: []),
			{ ...card("whole", ENGLISH_TIER), whole },
		]
	})
}

/**
 * `Menen` already says who goes: the pronoun is optional with these persons,
 * unless it is the word the card asks for, or the one `myös` bears on.
 */
const PRONOUNS: Record<string, string> = {
	minä: "sg1",
	sinä: "sg2",
	me: "pl1",
	te: "pl2",
}

const same = (a: readonly string[], b: readonly string[]) =>
	a.join(" ") === b.join(" ")

function unmatched(list: readonly string[], other: readonly string[]) {
	const left = [...other]
	return list.filter((word) => {
		const at = left.indexOf(word)
		if (at === -1) return true
		left.splice(at, 1)
		return false
	})
}

const differences = (said: readonly string[], wrote: readonly string[]) => ({
	missing: unmatched(said, wrote),
	extra: unmatched(wrote, said),
})

export function judge(
	typed: string,
	exercise: SentenceExercise,
	index: Index,
): Judgement {
	const said = words(exercise.answer)
	const wrote = words(typed)
	if (wrote.length === 0) return { verdict: "missed", explanation: null }
	if (same(said, wrote)) return { verdict: "exact" }
	const asWritten = differences(said, wrote)
	if (asWritten.missing.length === 0 && asWritten.extra.length === 0)
		return { verdict: "open", why: "order" }

	const own = words(exercise.whole.word)
	const isSubject = (word: string) => word in PRONOUNS && !own.includes(word)
	// The answer's verbs only: a pronoun that agrees with a verb written in
	// another person is another subject.
	const persons = new Set(said.flatMap((word) => index.persons[word] ?? []))
	const withoutSubject = (list: readonly string[]) =>
		list.filter(
			(word, at) =>
				!isSubject(word) ||
				!persons.has(PRONOUNS[word]) ||
				list[at - 1] === "myös",
		)
	// Written twice, a pronoun is one too many.
	if (wrote.some((word, at) => isSubject(word) && wrote.indexOf(word) !== at))
		return { verdict: "open", why: "sentence" }
	const [saidBare, wroteBare] = [withoutSubject(said), withoutSubject(wrote)]
	if (same(saidBare, wroteBare)) return { verdict: "wording" }
	const bare = differences(saidBare, wroteBare)
	if (bare.missing.length === 0 && bare.extra.length === 0)
		return { verdict: "open", why: "order" }

	// A pronoun only one of the two sentences has. One that both have, in
	// another place, is another order.
	const pronouns = [
		...unmatched(asWritten.missing, bare.missing),
		...unmatched(asWritten.extra, bare.extra),
	]
	const saysWhichYou = /\((singular|plural|polite)\)/.test(exercise.en)
	// What may be right as written: a subject pronoun where the answer has
	// another word, a « you » where the English names none, and a word the
	// deck gives the same sense.
	const isOpen = ({ answer, typed }: Slip) =>
		isSubject(answer) ||
		isSubject(typed) ||
		(!saysWhichYou && isYou(answer, index)) ||
		alike(answer, typed, index)
	const read = (said: readonly string[], wrote: readonly string[]) => {
		const slips = slipsOf(said, wrote)
		return slips?.some(isOpen) ? null : slips
	}
	const asIs = read(said, wrote)
	const slips = asIs ?? (pronouns.length > 0 ? read(saidBare, wroteBare) : null)
	if (!slips) return { verdict: "open", why: "sentence" }
	const spared = !asIs && { pronouns }
	const missed = slips.find(({ answer }) => own.includes(answer))
	if (missed)
		return {
			verdict: "missed",
			explanation:
				own.length === 1 ? ownWord(missed.typed, exercise, index) : null,
			...spared,
		}
	return {
		verdict: "word",
		slips: slips.map(({ typed, answer }) => ({
			typed,
			answer,
			explanation: otherWord(typed, answer, index),
		})),
		...spared,
	}
}

interface Slip {
	answer: string
	typed: string
}

const lemmasOf = (word: string, index: Index) =>
	index.lemmas.get(word) ?? [word]

/** A verb or a pronoun in a second person, of one or of several. */
const isYou = (word: string, index: Index) =>
	index.persons[word]?.some((person) => person.endsWith("2")) ||
	lemmasOf(word, index).some((lemma) => lemma === "sinä" || lemma === "te")

/** Whether an entry of one word lists the other as answering its cards too. */
function alike(a: string, b: string, index: Index) {
	const lists = (word: string, other: string) =>
		lemmasOf(word, index).some((lemma) =>
			index.entries
				.get(lemma)
				?.some((note) =>
					note.also?.some((entry) =>
						lemmasOf(other, index).includes(fold(entry)),
					),
				),
		)
	return lists(a, b) || lists(b, a)
}

/**
 * The words written in the place of others, while most of the sentence is the
 * one expected. None when a word also moved: the order differs too, or a
 * pronoun was left out and a word added.
 */
function slipsOf(
	said: readonly string[],
	wrote: readonly string[],
): Slip[] | null {
	if (said.length !== wrote.length) return null
	const slips = said.flatMap((answer, at) =>
		answer === wrote[at] ? [] : [{ answer, typed: wrote[at] }],
	)
	const inPlace = slips.length === unmatched(said, wrote).length
	return inPlace && slips.length <= said.length / 2 ? slips : null
}

function ownWord(
	wrote: string,
	{ noteId, whole }: SentenceExercise,
	index: Index,
): Explanation | null {
	const note = index.notes.get(noteId)
	const gap = note?.sentences.find(({ id }) => id === whole.gap)
	return note && gap ? inGap(wrote, note, gap, index) : null
}

/** The forms table names no form it is unsure of. */
function otherWord(
	wrote: string,
	answer: string,
	index: Index,
): Explanation | null {
	const lemma = index.lemmas.get(answer)?.[0]
	if (!lemma) return null
	const en = index.entries.get(lemma)?.[0].en ?? ""
	return written(
		wrote,
		answer,
		undefined,
		{ en, inSentence: true, lemma },
		index,
	)
}
