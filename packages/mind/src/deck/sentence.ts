import { sentenceOf } from "./blank.ts"
import type { Explanation, GrownExercise, Judgement } from "./exercise.ts"
import { inGap, written, wordsOf, type Index } from "./explain.ts"
import { compareAnswer } from "../engine/answer.ts"
import { fold } from "../spelling.ts"

/** How a blank of several words is read, in its sentence. */

const words = (text: string): string[] => wordsOf(fold(text))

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

/** An answer less the words around its blank, which are no mistake in it. */
export function withoutGiven(
	typed: string,
	{ before, answer, after }: GrownExercise,
): string {
	const wrote = typed.trim().split(/\s+/)
	const read = wrote.map((word) => words(word).join(" "))
	const asked = words(answer)
	const lead = repeated(words(before), read, asked)
	const tail = repeated(
		words(after).reverse(),
		read.slice(lead).reverse(),
		asked.toReversed(),
	)
	return wrote.slice(lead, wrote.length - tail).join(" ")
}

/**
 * How many of the last given words were typed first. `Hei hei` starts with a
 * word of the answer, unless that one comes again right after.
 */
function repeated(
	given: readonly string[],
	wrote: readonly string[],
	asked: readonly string[],
): number {
	for (let count = given.length; count > 0; count--) {
		const last = given.slice(-count)
		if (!same(last, wrote.slice(0, count))) continue
		const isAnswer = same(last, asked.slice(0, count))
		if (!isAnswer || same(last, wrote.slice(count, 2 * count))) return count
	}
	return 0
}

const differences = (said: readonly string[], wrote: readonly string[]) => ({
	missing: unmatched(said, wrote),
	extra: unmatched(wrote, said),
})

export function judge(
	typed: string,
	exercise: GrownExercise,
	index: Index,
): Judgement {
	const answered = words(withoutGiven(typed, exercise))
	if (answered.length === 0) return { verdict: "missed", explanation: null }
	const inSentence = (blank: readonly string[]) => [
		...words(exercise.before),
		...blank,
		...words(exercise.after),
	]
	const said = inSentence(words(exercise.answer))
	const wrote = inSentence(answered)
	if (same(said, wrote)) return { verdict: "exact" }
	const asWritten = differences(said, wrote)
	if (asWritten.missing.length === 0 && asWritten.extra.length === 0)
		return { verdict: "open", why: "order" }

	const [own] = words(exercise.own)
	const isSubject = (word: string) => word in PRONOUNS && word !== own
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
		typed === undefined
			? pronouns.includes(answer)
			: isSubject(answer) ||
				isSubject(typed) ||
				(!saysWhichYou && isYou(answer, index)) ||
				alike(answer, typed, index)
	const read = (said: readonly string[], wrote: readonly string[]) => {
		const slips = slipsOf(said, wrote) ?? slipsOfCut(said, wrote, index)
		return slips?.some(isOpen) ? null : slips
	}
	const asIs = read(said, wrote)
	const slips = asIs ?? (pronouns.length > 0 ? read(saidBare, wroteBare) : null)
	if (!slips) return { verdict: "open", why: "sentence" }
	const spared = !asIs && { pronouns }
	// `Hei hei` holds the card's word twice: once is enough.
	const missed =
		!answered.includes(own) && slips.find(({ answer }) => answer === own)
	if (missed)
		return {
			verdict: "missed",
			explanation:
				missed.typed === undefined
					? null
					: ownWord(missed.typed, exercise, index),
			...spared,
		}
	return {
		verdict: "word",
		slips: slips.flatMap(({ typed, answer }) =>
			typed === undefined
				? []
				: [{ typed, answer, explanation: otherWord(typed, answer, index) }],
		),
		...spared,
	}
}

interface Slip {
	answer: string
	/** Absent for a word left out. */
	typed?: string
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

/**
 * The same for an answer with words left out, or mostly misspelled. Nothing
 * says which place a word was written in, so each must be the sentence's own,
 * or meant for it.
 */
function slipsOfCut(
	said: readonly string[],
	wrote: readonly string[],
	index: Index,
): Slip[] | null {
	let at = 0
	const slips = said.flatMap((answer, place): Slip[] => {
		const typed = wrote[at]
		if (typed === answer) {
			at++
			return []
		}
		const isMeant =
			typed !== undefined &&
			!said.includes(typed, place) &&
			isMeantFor(typed, answer, index)
		if (!isMeant) return [{ answer }]
		at++
		return [{ answer, typed }]
	})
	return at === wrote.length ? slips : null
}

const undotted = (word: string) => word.normalize("NFD").replace(/\p{M}/gu, "")

/** Another form of the word, or no word of the pack and half of its letters. */
function isMeantFor(typed: string, answer: string, index: Index): boolean {
	const lemmas = index.lemmas.get(typed)
	if (lemmas) return lemmasOf(answer, index).some((it) => lemmas.includes(it))
	const { diff } = compareAnswer(undotted(typed), undotted(answer))
	const kept = diff
		.filter(({ kind }) => kind === "same")
		.reduce((sum, { text }) => sum + text.length, 0)
	return kept >= Math.max(typed.length, answer.length) / 2
}

function ownWord(
	wrote: string,
	{ noteId, variant }: GrownExercise,
	index: Index,
): Explanation | null {
	const note = index.notes.get(noteId)
	const gap = note?.sentences.find(({ id }) => id === sentenceOf(variant))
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
