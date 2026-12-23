import {
	clipTexts,
	clozeOf,
	compileGenerator,
	lemmaOf,
} from "../../src/deck/compile.ts"
import { generatedClozes } from "../../src/deck/compiled.ts"
import type { ClozeExercise } from "../../src/deck/exercise.ts"
import type {
	DeckSources,
	NoteSource,
	NounSource,
	Role,
} from "../../src/deck/schema.ts"
import { compareAnswer } from "../../src/engine/answer.ts"
import { readingKey, type Reading } from "./morphology.ts"

/**
 * What the native tools said about the deck, frozen by `attest.ts`. The
 * checks below replay it, so they need no tool and cover the whole deck: a
 * word or a form added since then has no entry and fails.
 */
export interface Attestation {
	tools: Record<string, string>
	/** Readings of every word of the deck, as `readingKey` writes them. */
	tokens: Record<string, { voikko: string[]; omorfi: string[] }>
	/**
	 * Every standard spelling Omorfi gives for a declared reading. Its
	 * generator has no ordinary verb and leaves theirs empty.
	 */
	spellings: Record<string, string[]>
	/**
	 * What Wiktionary's table says of the declared answer for a reading, with no
	 * entry when it has no such cell. Its text is share-alike: only the verdict
	 * is kept.
	 */
	wiktionary: Record<string, Record<string, string>>
}

/** `several`: the word has two spellings there, or a homograph has another. */
export type WiktionaryVerdict = "agrees" | "differs" | "several"

/**
 * `spellings`: Omorfi writes the form in more than one way, or neither it nor
 * Wiktionary could tell.
 */
export type Source = "voikko" | "omorfi" | "spellings" | "wiktionary"

/** `data/fi/settled.json`: what the tools could not agree on, ruled by hand. */
export interface Settled {
	/** Words Voikko does not know. */
	tokens: { token: string; reason: string }[]
	/** Lemmas a source files under another name. */
	lemmas: { lemma: string; readAs: string; reason: string }[]
	/** Forms some sources lack or spell differently. The others still count. */
	forms: {
		lemma: string
		form: string
		answer: string
		overrules: Source[]
		reason: string
	}[]
	/** Points of language the reviewers disagreed on. */
	language: { item: string; question: string; ruling: string; source: string }[]
}

/** A form the deck says is right: `kaupassa` is `kauppa` in `sg ine`. */
export interface Claim extends Reading {
	where: string
	answer: string
	opensSentence: boolean
}

export interface Sentence {
	where: string
	fi: string
}

/**
 * Pairs the app would take for one answer. Comparing every pair takes seconds,
 * so only texts with the same letters, accents aside, reach the engine. An
 * engine that forgave a different letter would need a wider group.
 */
export function sameAnswers<T>(
	items: readonly T[],
	textOf: (item: T) => string,
): [T, T][] {
	const groups = new Map<string, T[]>()
	const pairs: [T, T][] = []
	for (const item of items) {
		const text = textOf(item)
		const letters = text.normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "")
		const key = letters.toLowerCase()
		const group = groups.get(key) ?? []
		for (const other of group)
			if (compareAnswer(text, textOf(other)).correct) pairs.push([other, item])
		groups.set(key, [...group, item])
	}
	return pairs
}

/**
 * Notes a writer cannot tell apart. Both need a cue: the other note's answer
 * fits a prompt without one, and the app would mark it wrong.
 */
export function samePrompts(
	notes: readonly NoteSource[],
): [NoteSource, NoteSource][] {
	return sameAnswers(notes, ({ en }) => en).filter(
		([one, other]) => !one.cue || !other.cue || one.cue === other.cue,
	)
}

export const wordsOf = (text: string): string[] =>
	text.match(/\p{L}+(?:[-:]\p{L}+)*/gu) ?? []

export function fixedSentences({ notes }: DeckSources): Sentence[] {
	return notes.flatMap((note) =>
		note.sentences.map((sentence) => ({
			where: `${note.id} ${sentence.id}`,
			fi: clozeOf(sentence).plain,
		})),
	)
}

/** The whole output of the generator, for nouns and expressions alike. */
export function generatedExercises(deck: DeckSources): ClozeExercise[] {
	const generator = compileGenerator(deck)
	return deck.notes.flatMap((note) => generatedClozes(generator, note.id))
}

export function allSentences(deck: DeckSources): Sentence[] {
	return [
		...clipTexts(deck.notes).entries.map((fi) => ({ where: fi, fi })),
		...fixedSentences(deck),
		...generatedExercises(deck).map((exercise) => ({
			where: `${exercise.noteId} ${exercise.variant}`,
			fi: `${exercise.before}${exercise.answer}${exercise.after}`,
		})),
	]
}

const ROLE_FORMS: Record<Role, { inner: string; outer: string }> = {
	nom: { inner: "sg nom", outer: "sg nom" },
	gen: { inner: "sg gen", outer: "sg gen" },
	par: { inner: "sg par", outer: "sg par" },
	ess: { inner: "sg ess", outer: "sg ess" },
	ine: { inner: "sg ine", outer: "sg ine" },
	ela: { inner: "sg ela", outer: "sg ela" },
	ade: { inner: "sg ade", outer: "sg ade" },
	all: { inner: "sg all", outer: "sg all" },
	at: { inner: "sg ine", outer: "sg ade" },
	to: { inner: "sg ill", outer: "sg all" },
	from: { inner: "sg ela", outer: "sg abl" },
}

export const roleForm = (role: Role, { place }: NounSource): string =>
	ROLE_FORMS[role][place ?? "inner"]

export function claimsOf(deck: DeckSources): Claim[] {
	const entries = new Map(deck.notes.map((note) => [note.id, note.fi]))
	return [
		...deck.notes.flatMap((note) =>
			note.sentences.map((sentence) => {
				const { before, answer } = clozeOf(sentence)
				return {
					where: `${note.id} ${sentence.id}`,
					lemma: lemmaOf(note, sentence),
					form: sentence.form,
					answer,
					opensSentence: opensSentence(before),
				}
			}),
		),
		...deck.nouns.flatMap((noun) =>
			Object.entries(noun.fi).map(([role, answer]) => ({
				where: `noun ${noun.note} ${role}`,
				lemma: entries.get(noun.note)!,
				form: roleForm(role as Role, noun),
				answer,
				opensSentence: false,
			})),
		),
		...deck.patterns.flatMap(({ id, fi, expression }) =>
			expression
				? [
						{
							where: `pattern ${id}`,
							lemma: expression.lemma,
							form: expression.form,
							answer: expression.blank,
							opensSentence: opensSentence(fi.split(expression.blank)[0]),
						},
					]
				: [],
		),
	]
}

const opensSentence = (before: string): boolean => /(?:^|[.!?] )$/.test(before)

/** A capital that only opens a sentence is not part of the word. */
export function casings(word: string, opens: boolean): string[] {
	const lowered = word[0].toLowerCase() + word.slice(1)
	return opens && lowered !== word ? [lowered, word] : [word]
}

/** Words of a sentence, each with the spellings it may be looked up under. */
export function lookups(sentence: string): string[][] {
	return sentence
		.split(/(?<=[.!?]) /)
		.flatMap((part) =>
			wordsOf(part).map((word, index) => casings(word, index === 0)),
		)
}

/** Every word of the sentences is standard Finnish to Voikko. */
export function unknownWords(
	sentences: readonly Sentence[],
	attestation: Attestation,
	settled: Settled,
): string[] {
	const accepted = new Set(settled.tokens.map(({ token }) => token))
	return sentences.flatMap(({ where, fi }) =>
		lookups(fi)
			.filter(
				(spellings) =>
					!spellings.some(
						(word) =>
							accepted.has(word) ||
							(attestation.tokens[word]?.voikko.length ?? 0) > 0,
					),
			)
			.map(
				([word]) =>
					`${where}: ${word} is ${word in attestation.tokens ? "unknown to Voikko" : "not attested"}`,
			),
	)
}

export function claimKeys(
	{ lemma, form }: Reading,
	settled: Settled,
): string[] {
	const aliases = settled.lemmas.filter((alias) => alias.lemma === lemma)
	return [lemma, ...aliases.map((alias) => alias.readAs)].map((name) =>
		readingKey({ lemma: name, form }),
	)
}

/** Every source that has an opinion on a claimed form shares it. */
export function claimProblems(
	claim: Claim,
	attestation: Attestation,
	settled: Settled,
): string[] {
	const overruled = settled.forms
		.filter(
			({ lemma, form, answer }) =>
				lemma === claim.lemma &&
				form === claim.form &&
				answer.toLowerCase() === claim.answer.toLowerCase(),
		)
		.flatMap(({ overrules }) => overrules)
	return claimComplaints(claim, attestation, settled)
		.filter(({ source }) => !source || !overruled.includes(source))
		.map(({ problem }) => problem)
}

export interface Complaint {
	/** Absent when nobody was asked, which no ruling can excuse. */
	source?: Source
	problem: string
}

/** What each source holds against a claim, before any ruling. */
export function claimComplaints(
	claim: Claim,
	attestation: Attestation,
	settled: Settled,
): Complaint[] {
	const keys = claimKeys(claim, settled)
	const spellings = casings(claim.answer, claim.opensSentence)
	const label = `${claim.where}: ${claim.answer} as ${claim.lemma} ${claim.form}`
	const entries = spellings.flatMap((word) => attestation.tokens[word] ?? [])
	if (entries.length === 0) return [{ problem: `${label} is not attested` }]

	const reads = (tool: "voikko" | "omorfi"): boolean =>
		entries.some((entry) => keys.some((key) => entry[tool].includes(key)))
	// Voikko gives many uninflected words a class of their own: knowing the
	// word is enough there, and Omorfi tells whether it is uninflected.
	const isKnownEntry =
		claim.form === "inv" &&
		spellings.includes(claim.lemma) &&
		entries.some(({ voikko }) => voikko.length > 0)
	const misread = (["voikko", "omorfi"] as const).filter(
		(tool) => !reads(tool) && !(tool === "voikko" && isKnownEntry),
	)
	const complaints: Complaint[] = misread.map((source) => {
		const found = entries.flatMap((entry) => entry[source]).join(", ")
		return {
			source,
			problem: `${label}: ${source} reads ${found || "nothing"}`,
		}
	})

	const variants = new Set(
		keys.flatMap((key) => attestation.spellings[key] ?? []),
	)
	if (variants.size > 1) {
		complaints.push({
			source: "spellings",
			problem: `${label} could also be spelt ${[...variants].join(", ")}`,
		})
	}
	const verdict = attestation.wiktionary[keys[0]]?.[claim.answer.toLowerCase()]
	if (reads("omorfi") && variants.size === 0 && !verdict) {
		complaints.push({
			source: "spellings",
			problem: `${label} was not checked for other spellings`,
		})
	}
	if (verdict && verdict !== "agrees") {
		complaints.push({
			source: "wiktionary",
			problem: `${label}: Wiktionary has ${verdict === "several" ? "a second" : "another"} form`,
		})
	}
	return complaints
}
