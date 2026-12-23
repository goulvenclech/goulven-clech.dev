import type {
	CardType,
	ClozeExercise,
	Deck,
	DeckNote,
	Exercise,
} from "./exercise.ts"
import type { FrenchSlot, Role } from "./schema.ts"

/**
 * The deck as the browser receives it. `compile.ts` checks everything while
 * the site is built and serialises this shape as JSON; the browser opens it
 * with `openDeck` and trusts it. Keep this module free of runtime imports so
 * that Zod and the source files never reach the client.
 *
 * Nouns and patterns travel apart and meet in `openDeck`: their products
 * weigh several times more than their parts.
 */
export interface CompiledDeck {
	id: string
	notes: CompiledNote[]
	patterns: CompiledPattern[]
	/** By note id. */
	nouns: Record<string, CompiledNoun>
}

export interface CompiledNote extends DeckNote {
	audio: string
	sentences: CompiledSentence[]
}

export interface CompiledSentence {
	id: string
	before: string
	answer: string
	after: string
	hint?: string
	fr: string
	audio?: string
}

export interface CompiledPattern {
	id: string
	tier: number
	before: string
	role: Role
	after: string
	frBefore: string
	frSlot: FrenchSlot
	frAfter: string
	accepts: string[]
	expression?: { note: string; blank: string; hint?: string }
}

export interface CompiledNoun {
	classes: string[]
	lemma: string
	fi: Partial<Record<Role, string>>
	fr: Partial<Record<FrenchSlot, string>>
}

const FIXED_TIER = 1

export function openDeck(compiled: CompiledDeck): Deck {
	const notes = new Map(compiled.notes.map((note) => [note.id, note]))
	return {
		id: compiled.id,
		notes: compiled.notes.map(({ id, kind, fi, fr, rank }) => ({
			id,
			kind,
			fi,
			fr,
			rank,
		})),
		exercises(noteId, type) {
			const note = notes.get(noteId)
			return note ? exercisesOf(compiled, note, type) : []
		},
	}
}

function exercisesOf(
	deck: CompiledDeck,
	note: CompiledNote,
	type: CardType,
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
					fr: note.fr,
					example: {
						fi: `${example.before}${example.answer}${example.after}`,
						fr: example.fr,
						audio: example.audio,
					},
				},
			]
		}
		case "write":
			return [
				{ ...entry, type, fr: note.fr, answer: note.fi, audio: note.audio },
			]
		case "cloze":
			return [
				...note.sentences.map(({ id, ...sentence }) => ({
					...sentence,
					noteId: note.id,
					type,
					variant: id,
					tier: FIXED_TIER,
				})),
				...generatedClozes(deck, note.id),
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
		fr: frenchOf(pattern, noun),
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
		fr: frenchOf(pattern, noun),
	}
}

const frenchOf = (pattern: CompiledPattern, noun: CompiledNoun): string =>
	`${pattern.frBefore}${noun.fr[pattern.frSlot]!}${pattern.frAfter}`
