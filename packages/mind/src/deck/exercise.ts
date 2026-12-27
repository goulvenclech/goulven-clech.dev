/**
 * What a deck hands to the engine and the interface. Its own files and its
 * generator stay behind this module: nothing else reads them.
 */

/**
 * The types of every pack, as the log writes them. One card per note and type,
 * each with its own FSRS track.
 */
export const CARD_TYPES = [
	"listen",
	"write",
	"cloze",
	"find",
	"name",
	"capital",
	"flag",
] as const
export type CardType = (typeof CARD_TYPES)[number]

interface ExerciseBase {
	noteId: string
	/** Stable within a note and type; written on the review entry. */
	variant: string
	/** 1 is the easiest; a card's variants widen as it is passed. */
	tier: number
}

/** A photo that stands for a note's word. */
export interface NotePicture {
	src: string
	/** Width over height. */
	ratio: number
	/** What it shows, without the word. */
	alt: string
	/** Who took it, and its licence. */
	credit: string
}

/** Hear Finnish, recall the meaning, grade yourself. */
export interface ListenExercise extends ExerciseBase {
	type: "listen"
	/** Site-absolute URL of the clip. */
	audio: string
	fi: string
	en: string
	example?: { fi: string; en: string }
	/** The note's word, on a card that plays one of its sentences. */
	word?: { fi: string; en: string }
	/** Shown with a word that is new. */
	picture?: NotePicture
}

/** Read English or see a photo, type the Finnish. */
export interface WriteExercise extends ExerciseBase {
	type: "write"
	en: string
	/** What to write, when the question allows more than one answer. */
	cue?: string
	answer: string
	audio?: string
	/** Asks in place of the English. */
	picture?: NotePicture
	/** The word in use, for its answer. */
	example?: { fi: string; en: string }
}

/** Type what a Finnish sentence leaves blank: a word, or more around it. */
export interface ClozeExercise extends ExerciseBase {
	type: "cloze"
	before: string
	after: string
	/** Dictionary form of the card's word, shown in brackets after the blank. */
	hint?: string
	answer: string
	en: string
	/** What to write, when the English allows more than one answer. */
	cue?: string
	/** Absent for generated sentences: only fixed ones are recorded. */
	audio?: string
	/**
	 * The card's word as the sentence spells it, when the blank holds others
	 * too. It decides the grade.
	 */
	own?: string
}

export type GrownExercise = ClozeExercise & { own: string }

/** Tap a place on a map. */
export interface FindExercise extends ExerciseBase {
	type: "find"
	/** The map that has it, in `/maps/`. */
	map: string
	/** The note to tap. */
	answer: string
	/** The clip of its question, where a pack says it. */
	audio?: string
}

/** The same, asked in Finnish. */
export interface FinnishFindExercise extends FindExercise {
	fi: string
	audio: string
	/** The name in use. */
	example: { fi: string; en: string }
}

export type FinnishExercise =
	ListenExercise | WriteExercise | ClozeExercise | FinnishFindExercise

/** Type a name; the geography pack knows the place by its note. */
export interface NameExercise extends ExerciseBase {
	type: "name" | "capital" | "flag"
	answer: string
	audio?: undefined
}

export type PlaceExercise = FindExercise | NameExercise

export type Exercise = FinnishExercise | PlaceExercise

export const isGrown = (exercise: Exercise): exercise is GrownExercise =>
	exercise.type === "cloze" && exercise.own !== undefined

/** Nothing is left around the blank. */
export const isWholeSentence = (exercise: Exercise): boolean =>
	isGrown(exercise) && exercise.before === "" && exercise.after === ""

/** A review that was passed, as far as a pack reads it. */
export interface Passed {
	note: string
	type: CardType
	variant: string
}

export interface DeckNote {
	id: string
	/** Order of introduction, most useful first. */
	rank: number
	/** Its cards, in the order they open. */
	types: readonly CardType[]
	/**
	 * Those whose answer no earlier card has taught: the first time, they show
	 * it before they ask for it.
	 */
	introduced: readonly CardType[]
}

/** A pack: what one lesson button on the home screen opens. */
export interface Deck {
	id: string
	/** The pack's name on its lesson button, e.g. "Finnish". */
	title: string
	notes: readonly DeckNote[]
	/**
	 * Every exercise the note can produce for a type, in a stable order: the
	 * word alone or the gaps, lower tiers first, then the sentences a listen
	 * card plays or the blanks that have grown. Never empty for a note the deck
	 * lists.
	 */
	exercises(noteId: string, type: CardType): readonly Exercise[]
	/** The same pack, asking for more where the learner has passed enough. */
	grownBy?(passed: Iterable<Passed>): Deck
}

/** `null` leaves it to the comparison, letter by letter. */
export type Judge = (typed: string, exercise: Exercise) => Judgement | null

export type Explanation =
	/** Another word of the pack. */
	| { kind: "word"; fi: string; en: string }
	/** The right word in another form; both forms by name. */
	| { kind: "form"; fi: string; typedForm: string; answerForm: string }

/** A word of a grown blank that is not the card's own, and is off. */
export interface Slip {
	typed: string
	answer: string
	explanation: Explanation | null
}

export type Judgement =
	| { verdict: "exact" }
	/** Another right wording: a subject pronoun more or less. */
	| { verdict: "wording" }
	/**
	 * The card's word is right; other words are off, or left out, and change no
	 * grade.
	 */
	| { verdict: "word"; slips: readonly Slip[]; pronouns?: readonly string[] }
	/**
	 * The card's word is wrong or missing. `pronouns`, here and above: the
	 * subject pronouns only one of the two sentences has, which are no mistake.
	 */
	| {
			verdict: "missed"
			explanation: Explanation | null
			pronouns?: readonly string[]
	  }
	/**
	 * Only the learner can tell: the same words in another order, or another
	 * sentence altogether. Finnish order is free, but not every order means
	 * the same, so no rule passes one.
	 */
	| { verdict: "open"; why: "order" | "sentence" }
	/** The right name, misspelt. */
	| { verdict: "slip" }
	/** The name of another note of the pack, or a tap on it; `null` for none. */
	| { verdict: "mistaken"; other: string | null }

const PASSING: readonly Judgement["verdict"][] = [
	"exact",
	"wording",
	"word",
	"slip",
]

/** Whether the answer passes before the learner says more. */
export const counts = ({ verdict }: Judgement): boolean =>
	PASSING.includes(verdict)
