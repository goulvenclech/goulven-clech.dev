import type {
	CardType,
	ClozeExercise,
	Deck,
	DeckNote,
	Exercise,
} from "./exercise.ts"
import { explainer, indexer, type Index } from "./explain.ts"
import type { EnglishSlot, Role } from "./schema.ts"
import { judge, sentenceCards } from "./sentence.ts"

/**
 * The deck as the browser receives it. `compile.ts` checks everything while
 * the site is built and serialises this shape as JSON; the browser opens it
 * with `openDeck` and trusts it. Keep this module free of imports that pull
 * in Zod or the source files: they must never reach the client.
 *
 * Nouns and patterns travel apart and meet in `openDeck`: their products
 * weigh several times more than their parts.
 */
export interface CompiledDeck {
	id: string
	title: string
	notes: CompiledNote[]
	patterns: CompiledPattern[]
	/** By note id. */
	nouns: Record<string, CompiledNoun>
	forms: CompiledForms
	/**
	 * By spelling: the persons it may be as a verb (`sg1`), for the subject
	 * pronoun it makes optional.
	 */
	persons: Record<string, string[]>
}

/**
 * By dictionary form, then by spelling: the form's label in the deck's
 * notation, or `""` for a form no single name is certain of.
 */
export type CompiledForms = Record<string, Record<string, string>>

export interface CompiledNote extends DeckNote {
	/** For the write card alone, so `DeckNote` does not have it. */
	cue?: string
	/** Other entries that also answer this note's cards, for explanations. */
	also?: string[]
	audio: string
	sentences: CompiledSentence[]
}

export interface CompiledSentence {
	id: string
	before: string
	answer: string
	after: string
	hint?: string
	en: string
	cue?: string
	audio?: string
	/** The answer's form in the deck's notation: `sg ine`, `prs sg1`. */
	form: string
	/** Every word as the dictionary gives it, when each is one word only. */
	given?: string[]
}

export interface CompiledPattern {
	id: string
	tier: number
	before: string
	role: Role
	after: string
	enBefore: string
	enSlot: EnglishSlot
	enAfter: string
	accepts: string[]
	expression?: { note: string; blank: string; hint?: string }
}

export interface CompiledNoun {
	classes: string[]
	lemma: string
	fi: Partial<Record<Role, string>>
	en: Partial<Record<EnglishSlot, string>>
}

const FIXED_TIER = 1
/** A sentence is heard once its word alone was recognised twice. */
const LISTEN_SENTENCE_TIER = 3

export function openDeck(compiled: CompiledDeck): Deck {
	const notes = new Map(compiled.notes.map((note) => [note.id, note]))
	const index = indexer(compiled)
	return {
		id: compiled.id,
		title: compiled.title,
		notes: compiled.notes.map(({ id, kind, fi, en, rank }) => ({
			id,
			kind,
			fi,
			en,
			rank,
		})),
		exercises(noteId, type) {
			const note = notes.get(noteId)
			return note ? exercisesOf(compiled, note, type, index) : []
		},
		explain: explainer(index),
		judge: (typed, exercise) => judge(typed, exercise, index()),
	}
}

function exercisesOf(
	deck: CompiledDeck,
	note: CompiledNote,
	type: CardType,
	index: () => Index,
): Exercise[] {
	const entry = { noteId: note.id, variant: "entry", tier: FIXED_TIER }
	switch (type) {
		case "listen": {
			const [example] = note.sentences
			return [
				{
					...entry,
					type,
					audio: note.audio,
					fi: note.fi,
					en: note.en,
					example: {
						fi: `${example.before}${example.answer}${example.after}`,
						en: example.en,
						audio: example.audio,
					},
				},
				...note.sentences.flatMap(({ id, before, answer, after, en, audio }) =>
					audio
						? [
								{
									noteId: note.id,
									type,
									variant: id,
									tier: LISTEN_SENTENCE_TIER,
									audio,
									fi: `${before}${answer}${after}`,
									en,
									word: { fi: note.fi, en: note.en },
								},
							]
						: [],
				),
			]
		}
		case "write":
			return [
				{
					...entry,
					type,
					en: note.en,
					cue: note.cue,
					answer: note.fi,
					audio: note.audio,
				},
			]
		case "cloze":
			return [
				...note.sentences.map(({ id, form: _form, ...sentence }) => ({
					...sentence,
					noteId: note.id,
					type,
					variant: id,
					tier: FIXED_TIER,
				})),
				...generatedClozes(deck, note.id),
				...sentenceCards(note, index()),
			]
	}
}

/**
 * Every sentence the patterns give a note: as the noun that fills the hole,
 * or as the expression the frame comes from.
 */
export function generatedClozes(
	{ patterns, nouns }: Pick<CompiledDeck, "patterns" | "nouns">,
	noteId: string,
): ClozeExercise[] {
	const own = nouns[noteId]
	return patterns.flatMap((pattern) => {
		if (own && accepts(pattern, own)) {
			return [nounCloze(pattern, noteId, own)]
		}
		if (pattern.expression?.note !== noteId) return []
		return Object.entries(nouns)
			.filter(([, noun]) => accepts(pattern, noun))
			.map(([nounId, noun]) => expressionCloze(pattern, nounId, noun))
	})
}

const accepts = (pattern: CompiledPattern, noun: CompiledNoun): boolean =>
	noun.classes.some((name) => pattern.accepts.includes(name))

function nounCloze(
	pattern: CompiledPattern,
	noteId: string,
	noun: CompiledNoun,
): ClozeExercise {
	const answer = noun.fi[pattern.role]!
	return {
		type: "cloze",
		noteId,
		variant: pattern.id,
		tier: pattern.tier,
		before: pattern.before,
		answer,
		after: pattern.after,
		hint: answer === noun.lemma ? undefined : noun.lemma,
		en: englishOf(pattern, noun),
	}
}

function expressionCloze(
	pattern: CompiledPattern,
	nounId: string,
	noun: CompiledNoun,
): ClozeExercise {
	const { note, blank, hint } = pattern.expression!
	const [before, rest] = pattern.before.split(blank)
	return {
		type: "cloze",
		noteId: note,
		variant: `${pattern.id}.${nounId}`,
		tier: pattern.tier,
		before,
		answer: blank,
		after: `${rest}${noun.fi[pattern.role]!}${pattern.after}`,
		hint,
		en: englishOf(pattern, noun),
	}
}

const englishOf = (pattern: CompiledPattern, noun: CompiledNoun): string =>
	`${pattern.enBefore}${noun.en[pattern.enSlot]!}${pattern.enAfter}`
