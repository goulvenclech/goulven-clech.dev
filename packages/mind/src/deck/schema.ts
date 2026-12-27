import { z } from "zod"
import { parseCloze } from "./cloze.ts"

/**
 * The deck's source files, `data/<deck>/`. They are read when the site is
 * built, by the tests and by the authoring scripts, never by the browser.
 */

/** What a noun can stand for: a pattern accepts whole classes of nouns. */
export const NOUN_CLASSES = [
	"place",
	/** One says `museossa` but often meets `museolla`: a venue has one case. */
	"venue",
	/** A place one looks for in town. */
	"amenity",
	"food",
	"drink",
	/** Food one buys but does not eat on its own. */
	"staple",
	/** What a waiter brings by the piece. */
	"order",
	"fruit",
	"thing",
	/** A thing one carries around. */
	"belonging",
	"pet",
	"person",
	/** A person one can point to with `the`. */
	"known",
	"vehicle",
	/** A vehicle that leaves at a set time. */
	"transit",
	"day",
	"month",
] as const

/** Finnish roles a pattern can ask for; `at`, `to` and `from` need a place. */
export const ROLES = [
	"nom",
	"gen",
	"par",
	"ess",
	"ine",
	"ela",
	"ade",
	"all",
	"at",
	"to",
	"from",
] as const
export type Role = (typeof ROLES)[number]

/**
 * English strings a pattern can ask for, article and preposition included, so
 * that no rule ever has to choose between `a` and `an` or `at` and `in`.
 */
export const ENGLISH_SLOTS = [
	"def",
	"indef",
	/** `coffee`, `Monday`: no article. */
	"bare",
	"plural",
	"at",
	"to",
	"from",
] as const
export type EnglishSlot = (typeof ENGLISH_SLOTS)[number]

// Clips are keyed by this text and typed answers are compared with it, so two
// spellings of the same letter must not both get in: the alphabets below hold
// no combining mark.
const plainText = (allowed: RegExp) =>
	z
		.string()
		.min(1)
		.max(200)
		.regex(allowed)
		.refine((text) => text === text.trim() && !text.includes("  "), {
			error: "stray space",
		})

const finnishText = plainText(/^[a-zåäöšž0-9 ,.!?:-]+$/i)
const markedText = plainText(/^[a-zåäöšž0-9 ,.!?:{}-]+$/i)
/** Straight apostrophes: `compile.ts` curls them. */
const englishText = plainText(/^[a-zåäöé0-9 ,.!?:;'()-]+$/i)
const markedEnglish = plainText(/^[a-zåäöé0-9 ,.!?:;'(){}-]+$/i)

/**
 * How to word the answer, kept apart from the English because listen cards
 * show the English and nobody writes there.
 */
const cueText = plainText(/^[a-zåäö ,-]+$/)

const word = finnishText.refine((text) => !/[ ,.!?]/.test(text), {
	error: "more than one word",
})

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)

/**
 * The grammatical form the author means, in the notation of
 * `scripts/deck/morphology.ts`: `sg ine`, `prs sg1`, `inv`.
 */
const form = z.string().regex(/^[a-z0-9]+(?: [a-z0-9]+)*$/)

const sentenceSchema = z.strictObject({
	/** Written on review entries: never reuse or renumber one. */
	id: z.string().regex(/^s[1-9]$/),
	/** The blank is marked in place: `Olen {kaupassa}.` */
	fi: markedText.refine(
		(text) => {
			const cloze = parseCloze(text)
			return cloze !== null && word.safeParse(cloze.answer).success
		},
		{ error: "needs exactly one marked word" },
	),
	en: englishText,
	cue: cueText.optional(),
	/** Dictionary form of the blank; a word note's own entry by default. */
	lemma: word.optional(),
	form,
})
export type SentenceSource = z.infer<typeof sentenceSchema>

/** Understanding before producing, producing before using. */
export const NOTE_CARDS = ["listen", "write", "cloze"] as const

const noteSchema = z.strictObject({
	/** The review log refers to notes by id, for ever. */
	id: slug.max(40),
	kind: z.enum(["word", "expression"]),
	fi: finnishText,
	en: englishText,
	cue: cueText.optional(),
	/**
	 * Other entries of the deck that also answer this note's cards, by a sense
	 * their own note does not give: `terve` for « hi ». A correction then does
	 * not call them another word. They are still not the answer.
	 */
	also: z.array(finnishText).min(1).optional(),
	/**
	 * Its cards, when it has not all three. Only the first presents a note: a
	 * write card does it with a picture.
	 */
	cards: z
		.tuple([z.enum(["listen", "find", "write"])], z.enum(["write", "cloze"]))
		.optional(),
	/** A listen or a cloze card needs two; the others show the first. */
	sentences: z.array(sentenceSchema).min(1).max(3),
})
export type NoteSource = z.infer<typeof noteSchema>

const hole = (names: readonly string[]) =>
	new RegExp(`^[^{}]+\\{(${names.join("|")})\\}[^{}]*$`)

/**
 * A sentence with one hole. The frame alone decides the case of the noun, so
 * every noun of an accepted class gives a correct sentence. The hole never
 * opens the sentence, which keeps capital letters out of the noun data.
 */
const patternSchema = z.strictObject({
	id: slug.max(20),
	/** Fixed sentences are tier 1. */
	tier: z.int().min(2).max(4),
	fi: markedText.regex(hole(ROLES)),
	en: markedEnglish.regex(hole(ENGLISH_SLOTS)),
	accepts: z.array(z.enum(NOUN_CLASSES)).min(1),
	/**
	 * The expression the frame comes from. Its card gets the same sentences
	 * with this word, found once before the hole, blanked instead of the noun.
	 */
	expression: z
		.strictObject({ note: slug, blank: word, lemma: word, form })
		.optional(),
})
export type PatternSource = z.infer<typeof patternSchema>

const nounSchema = z.strictObject({
	/** The word note this noun belongs to. */
	note: slug,
	classes: z.array(z.enum(NOUN_CLASSES)).min(1),
	/** `inner` places say `kaupassa`, `outer` ones `asemalla`. */
	place: z.enum(["inner", "outer"]).optional(),
	fi: z.partialRecord(z.enum(ROLES), word),
	en: z.partialRecord(z.enum(ENGLISH_SLOTS), englishText),
})
export type NounSource = z.infer<typeof nounSchema>

/** The map of the pack's places, and how it asks for one of them. */
const mapSchema = z.strictObject({
	/** A frame of `scripts/geography/frames.ts`. */
	name: slug,
	/** The hole takes a note's entry as it is. */
	question: markedText.regex(hole(["nom"])),
	/** Longitude and latitude, by note. */
	towns: z.record(slug, z.tuple([z.number(), z.number()])),
	/** Their `ne_id` in Natural Earth, by note. */
	lakes: z.record(slug, z.int()).default({}),
	/** Their `rivernum` in Natural Earth, by note. */
	rivers: z.record(slug, z.int()).default({}),
})

/** A photo that a note's write card asks about, in `public/pictures/<deck>/`. */
const pictureSchema = z.strictObject({
	note: slug,
	/** Named after its content: a name that answers would show in the page. */
	file: z.string().regex(/^[0-9a-f]{8}\.webp$/),
	/** Width over height. */
	ratio: z.number().positive(),
	/** What it shows, without its name: read out with the question. */
	alt: englishText,
	/** Who took it, and its licence; `LICENSE.txt` beside it says the rest. */
	credit: z.string().min(1),
})
export type PictureSource = z.infer<typeof pictureSchema>

export const deckSourcesSchema = z.strictObject({
	/** The pack's name on its lesson button. */
	title: englishText,
	notes: z.array(noteSchema),
	/** Every note id once, most useful first: a note's place is its rank. */
	order: z.array(slug),
	patterns: z.array(patternSchema),
	nouns: z.array(nounSchema),
	map: mapSchema.optional(),
	pictures: z.array(pictureSchema).default([]),
})
export type DeckSources = z.infer<typeof deckSourcesSchema>
