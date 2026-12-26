import type { CompiledDeck, CompiledNote } from "./compiled.ts"
import type { Explanation, FinnishExercise } from "./exercise.ts"
import { fold } from "../spelling.ts"
import { BASIC_FORM, formName } from "./formName.ts"

/**
 * What a correction may add to the pencil marks, and only when it is certain:
 * the answer typed is another word of the pack, or the right word in another
 * form. Anything else gets `null`, and the card shows its correction alone.
 * A listen card never names a form: nothing on it asked for one.
 */
export function explainer(
	indexOf: () => Index,
): (typed: string, exercise: FinnishExercise) => Explanation | null {
	return (typed, exercise) => {
		const index = indexOf()
		const note = index.notes.get(exercise.noteId)
		const wrote = fold(typed)
		if (!note || wrote === "") return null
		switch (exercise.type) {
			case "listen":
				return heard(wrote, fold(exercise.fi), index)
			case "write": {
				const answer = fold(exercise.answer)
				const inSentence = wordsOf(answer).length > 1
				const asked = {
					en: note.en,
					also: note.also,
					inSentence,
					lemma: answer,
				}
				return written(wrote, answer, undefined, asked, index)
			}
			case "cloze": {
				const sentence = note.sentences.find(
					({ id }) => id === exercise.variant,
				)
				const gap = { ...exercise, form: sentence?.form }
				return inGap(wrote, note, gap, index)
			}
		}
	}
}

/** What was written in a gap, or for the gap's word in its sentence. */
export function inGap(
	wrote: string,
	note: CompiledNote,
	gap: { answer: string; hint?: string; form?: string },
	index: Index,
): Explanation | null {
	// A gap hints at the dictionary form whenever its answer is not it.
	const lemma = fold(gap.hint ?? gap.answer)
	const asked = { en: note.en, also: note.also, inSentence: true, lemma }
	return written(wrote, fold(gap.answer), gap.form, asked, index)
}

export interface Index {
	notes: ReadonlyMap<string, CompiledNote>
	/** By spelling: the notes with that entry. */
	entries: ReadonlyMap<string, readonly CompiledNote[]>
	/** By spelling: the words of the pack it is a form of. */
	lemmas: ReadonlyMap<string, readonly string[]>
	/**
	 * By entry that is itself a form (`apua`): the dictionary words its own
	 * note asks it under (`apu`). The table keeps such an entry a word of its
	 * own, so the tie is only known here.
	 */
	filedUnder: ReadonlyMap<string, readonly string[]>
	forms: CompiledDeck["forms"]
	persons: CompiledDeck["persons"]
	/** Every spelling a card of the deck asks for. */
	asked: ReadonlySet<string>
}

export function indexer(deck: CompiledDeck): () => Index {
	// Built when a card first needs it, not when the deck opens.
	let index: Index | undefined
	return () => (index ??= indexOf(deck))
}

function indexOf({
	notes,
	nouns,
	patterns,
	forms,
	persons,
}: CompiledDeck): Index {
	const entries = new Map<string, CompiledNote[]>()
	for (const note of notes) {
		const key = fold(note.fi)
		entries.set(key, [...(entries.get(key) ?? []), note])
	}
	const filedUnder = new Map<string, string[]>()
	for (const note of notes) {
		const entry = fold(note.fi)
		for (const { answer, hint } of note.sentences)
			if (hint && fold(answer) === entry)
				filedUnder.set(entry, [...(filedUnder.get(entry) ?? []), fold(hint)])
	}
	const lemmas = new Map<string, string[]>()
	for (const [lemma, spellings] of Object.entries(forms))
		for (const spelling of Object.keys(spellings))
			lemmas.set(spelling, [...(lemmas.get(spelling) ?? []), lemma])
	const asked = [
		...notes.flatMap(({ fi, sentences }) => [
			fi,
			...sentences.map(({ answer }) => answer),
		]),
		...Object.values(nouns).flatMap(({ fi }) => Object.values(fi)),
		...patterns.flatMap(({ expression }) => expression?.blank ?? []),
	].flatMap((text) => wordsOf(fold(text)))
	return {
		notes: new Map(notes.map((note) => [note.id, note])),
		entries,
		lemmas,
		filedUnder,
		forms,
		persons,
		asked: new Set(asked),
	}
}

/** The words two spellings are both a form of. */
const sharedLemmas = (a: string, b: string, { lemmas }: Index): string[] =>
	(lemmas.get(a) ?? []).filter((lemma) => lemmas.get(b)?.includes(lemma))

/** Nobody hears a comma. */
export const wordsOf = (text: string): string[] =>
	text
		.replace(/[,:]/g, "")
		.split(" ")
		.filter((word) => word !== "")

/** Every word typed is a word of the answer, in whatever form. */
function isPartOfAnswer(wrote: string, answer: string, index: Index): boolean {
	const expected = wordsOf(answer)
	return wordsOf(wrote).every((word) =>
		expected.some(
			(said) =>
				said === word ||
				sharedLemmas(word, said, index).length > 0 ||
				index.filedUnder.get(said)?.includes(word),
		),
	)
}

export function written(
	wrote: string,
	answer: string,
	/** The answer's form as the deck declares it, for a sentence of its own. */
	declared: string | undefined,
	asked: Asked & { lemma: string },
	index: Index,
): Explanation | null {
	if (wrote === answer) return null
	const shared = sharedLemmas(wrote, answer, index)
	// A form of the word asked for is never read as another word: `voi` is
	// butter, and also what `voida` gives.
	if (shared.length === 0) return otherWord(wrote, answer, asked, index)
	// Two forms of another word say nothing of this one: `sitä` and `sinä` are
	// both forms of `se`.
	const [lemma] = shared
	if (shared.length > 1 || lemma !== asked.lemma) return null
	const labels = index.forms[lemma]
	const typedForm = nameIn(labels[wrote], wrote, lemma)
	// The table first: it reads a word that is plural in the dictionary (`me`)
	// as it does on the typed side.
	const answerForm = nameIn(labels[answer] || declared, answer, lemma)
	if (!typedForm || !answerForm || typedForm === answerForm) return null
	return { kind: "form", fi: wrote, typedForm, answerForm }
}

/**
 * Only the dictionary's own spelling is "the basic form": `kotona` does not
 * inflect, and is not what the dictionary gives for `koti`.
 */
function nameIn(
	label: string | undefined,
	spelling: string,
	lemma: string,
): string | null {
	const name = label ? formName(label) : null
	return name === BASIC_FORM && spelling !== lemma ? null : name
}

/** What was heard: another word of the pack, as a whole or among its words. */
function heard(
	wrote: string,
	answer: string,
	index: Index,
): Explanation | null {
	if (wrote === answer) return null
	if (sharedLemmas(wrote, answer, index).length > 0) return null
	const [typed, expected] = [wordsOf(wrote), wordsOf(answer)]
	const inSentence = expected.length > 1
	const whole = otherWord(wrote, answer, { en: "", inSentence }, index)
	if (whole) return whole
	// Word for word only: with a word more or less, nothing lines up.
	if (typed.length !== expected.length) return null
	const words = typed.map((word) =>
		otherWord(word, answer, { en: "", inSentence: true }, index),
	)
	return words.find((line) => line !== null) ?? null
}

interface Asked {
	/** The meaning the card asked for, to tell a synonym from a mistake. */
	en: string
	/**
	 * Whether the answer sits among other words. There a spelling that is also
	 * a form of another word may be that word: `tuli` is fire, and « came ».
	 */
	inSentence: boolean
	/** Entries that answer the card too, where it asks from the English. */
	also?: readonly string[]
}

function otherWord(
	wrote: string,
	answer: string,
	{ en, inSentence, also }: Asked,
	index: Index,
): Explanation | null {
	// A part of the answer is an answer cut short, not another word.
	if (isPartOfAnswer(wrote, answer, index)) return null
	const [entry, ...homographs] = index.entries.get(wrote) ?? []
	if (!entry || homographs.length > 0) return null
	const isAlsoAForm = index.lemmas.get(wrote)?.some((lemma) => lemma !== wrote)
	if (inSentence && isAlsoAForm) return null
	if (sameMeaning(entry.en, en) || also?.includes(entry.fi)) return null
	return { kind: "word", fi: entry.fi, en: entry.en }
}

const senses = (en: string): string[] =>
	en
		.toLowerCase()
		.split(/[,;]| or /)
		.map((sense) => sense.replace(/[.!?]+$/, "").trim())
		.filter((sense) => sense !== "")

/**
 * The other word says nothing the card did not: a synonym is "I was right"
 * ground, not a mistake to explain.
 */
function sameMeaning(other: string, asked: string): boolean {
	const known = new Set(senses(asked))
	return senses(other).every((sense) => known.has(sense))
}
