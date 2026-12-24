/**
 * What the deck hands to the engine and the interface. The deck's own files
 * and its generator stay behind this module: nothing else reads them.
 */

/**
 * One card per note and type, each with its own FSRS track. A lesson mixes
 * the three types.
 */
export const CARD_TYPES = ["listen", "write", "cloze"] as const
export type CardType = (typeof CARD_TYPES)[number]

interface ExerciseBase {
	noteId: string
	/** Stable within a note and type; written on the review entry. */
	variant: string
	/** 1 is the easiest; a card's variants widen as it is passed. */
	tier: number
}

/** Hear Finnish, recall the meaning, grade yourself. */
export interface ListenExercise extends ExerciseBase {
	type: "listen"
	/** Site-absolute URL of the clip. */
	audio: string
	fi: string
	en: string
	example?: { fi: string; en: string; audio?: string }
	/** The note's word, on a card that plays one of its sentences. */
	word?: { fi: string; en: string }
}

/** Read English, type the Finnish. */
export interface WriteExercise extends ExerciseBase {
	type: "write"
	en: string
	/** What to write, when the English allows more than one answer. */
	cue?: string
	answer: string
	audio?: string
}

/** Type the missing word of a Finnish sentence. */
export interface ClozeExercise extends ExerciseBase {
	type: "cloze"
	before: string
	after: string
	/** Dictionary form of the answer, shown in brackets after the blank. */
	hint?: string
	answer: string
	en: string
	/** What to write, when the English allows more than one answer. */
	cue?: string
	/** Absent for generated sentences: only fixed ones are recorded. */
	audio?: string
}

export type Exercise = ListenExercise | WriteExercise | ClozeExercise

export interface DeckNote {
	id: string
	kind: "word" | "expression"
	fi: string
	en: string
	/** Order of introduction, most useful first. */
	rank: number
}

/** A pack: what one lesson button on the home screen opens. */
export interface Deck {
	id: string
	/** The pack's name on its lesson button, e.g. "Finnish". */
	title: string
	notes: readonly DeckNote[]
	/**
	 * Every exercise the note can produce for a type, in a stable order:
	 * lower tiers first, and for a listen card the word alone before its
	 * sentences. Never empty for a note the deck lists.
	 */
	exercises(noteId: string, type: CardType): readonly Exercise[]
	/**
	 * What a correction may add about an answer that differs from the
	 * exercise's own, and only when it is certain; `null` otherwise.
	 */
	explain(typed: string, exercise: Exercise): Explanation | null
}

export type Explanation =
	/** Another word of the pack. */
	| { kind: "word"; fi: string; en: string }
	/** The right word in another form; both forms by name. */
	| { kind: "form"; fi: string; typedForm: string; answerForm: string }
