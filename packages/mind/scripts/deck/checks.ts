import {
	clipTexts,
	clozeOf,
	compileGenerator,
	lemmaOf,
} from "../../src/deck/compile.ts"
import { generatedClozes } from "../../src/deck/compiled.ts"
import type { ClozeExercise } from "../../src/deck/exercise.ts"
import type { DeckSources, NounSource, Role } from "../../src/deck/schema.ts"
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
	/** Every standard spelling Omorfi gives for a declared reading. */
	spellings: Record<string, string[]>
	/**
	 * The spellings Wiktionary's table gives for a declared reading; empty
	 * when it has no such cell.
	 */
	wiktionary: Record<string, string[]>
}

/** `data/fi/settled.json`: what the tools could not agree on, ruled by hand. */
export interface Settled {
	/** Words Voikko does not know. */
	tokens: { token: string; reason: string }[]
	/** Lemmas a source files under another name. */
	lemmas: { lemma: string; readAs: string; reason: string }[]
	/** Forms one source lacks or spells differently. */
	forms: { lemma: string; form: string; answer: string; reason: string }[]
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
	ela: { inner: "sg ela", outer: "sg ela" },
	ade: { inner: "sg ade", outer: "sg ade" },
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
	const isSettled = settled.forms.some(
		(ruling) =>
			ruling.answer.toLowerCase() === claim.answer.toLowerCase() &&
			ruling.lemma === claim.lemma &&
			ruling.form === claim.form,
	)
	if (isSettled) return []

	const keys = claimKeys(claim, settled)
	const spellings = casings(claim.answer, claim.opensSentence)
	const label = `${claim.where}: ${claim.answer} as ${claim.lemma} ${claim.form}`
	const entries = spellings.flatMap((word) => attestation.tokens[word] ?? [])
	if (entries.length === 0) return [`${label} is not attested`]

	const problems = (["voikko", "omorfi"] as const)
		.filter(
			(tool) =>
				!entries.some((entry) => keys.some((key) => entry[tool].includes(key))),
		)
		.map((tool) => {
			const found = entries.flatMap((entry) => entry[tool]).join(", ")
			return `${label}: ${tool} reads ${found || "nothing"}`
		})
	const variants = keys.flatMap((key) => attestation.spellings[key] ?? [])
	if (variants.length > 1) {
		problems.push(`${label} could also be spelt ${variants.join(", ")}`)
	}
	const table = keys.flatMap((key) => attestation.wiktionary[key] ?? [])
	if (table.length > 0 && !spellings.some((word) => table.includes(word))) {
		problems.push(`${label}: Wiktionary has ${table.join(", ")}`)
	}
	return problems
}
