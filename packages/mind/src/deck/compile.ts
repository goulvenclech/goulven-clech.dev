import type { AudioManifest } from "./audioManifest.ts"
import { audioUrl } from "./audioManifest.ts"
import { parseCloze, type Cloze } from "./cloze.ts"
import type {
	CompiledDeck,
	CompiledNote,
	CompiledNoun,
	CompiledPattern,
} from "./compiled.ts"
import {
	compileForms,
	compilePersons,
	givenWords,
	type AskedWords,
	type Tokens,
} from "./forms.ts"
import { fold } from "../spelling.ts"
import {
	deckSourcesSchema,
	type DeckSources,
	type EnglishSlot,
	type NoteSource,
	type NounSource,
	type PatternSource,
	type Role,
	type SentenceSource,
} from "./schema.ts"

/**
 * Turns the deck files into what the browser downloads, or throws with every
 * problem found. Runs while the site is built and in the tests: serve the
 * result as JSON and open it with `openDeck` from `compiled.ts`. `tokens` is
 * what a morphology check read in the deck's words; without it a correction
 * only knows the forms the deck declares.
 */
export function compileDeck(
	id: string,
	sources: unknown,
	manifest: AudioManifest,
	tokens: Tokens = {},
): CompiledDeck {
	const deck = parseDeckSources(sources)
	const missing = deck.notes
		.map((note) => note.fi)
		.filter((text) => !(text in manifest.clips))
	if (missing.length > 0) {
		throw new Error(`No audio clip for: ${missing.join(" | ")}`)
	}
	const clip = (text: string): string | undefined =>
		text in manifest.clips ? audioUrl(id, manifest.clips[text]) : undefined

	const byId = new Map(deck.notes.map((note) => [note.id, note]))
	const asked = askedWords(deck)
	const given = (plain: string, own: { answer: string; lemma: string }) =>
		givenWords(plain, own, asked, tokens)
	return {
		id,
		title: deck.title,
		notes: deck.order.map((noteId, index) =>
			compileNote(byId.get(noteId)!, index + 1, clip, given),
		),
		...compileGenerator(deck),
		forms: compileForms(deck, tokens),
		persons: compilePersons(deck.notes, asked, tokens),
	}
}

/**
 * Every text that needs a clip. A note without one breaks the build; a
 * sentence without one stays silent.
 */
export function clipTexts(notes: readonly NoteSource[]): {
	entries: string[]
	sentences: string[]
} {
	return {
		entries: notes.map((note) => note.fi),
		sentences: notes.flatMap((note) =>
			note.sentences.map((sentence) => clozeOf(sentence).plain),
		),
	}
}

export function parseDeckSources(sources: unknown): DeckSources {
	const deck = deckSourcesSchema.parse(sources)
	const problems = [...noteProblems(deck), ...generatorProblems(deck)]
	if (problems.length > 0) {
		throw new Error(`Invalid deck:\n${problems.join("\n")}`)
	}
	return deck
}

function askedWords({ notes, patterns }: DeckSources): AskedWords {
	const lemmasOf = (note: NoteSource) =>
		note.sentences.map((sentence) => lemmaOf(note, sentence))
	const filed = new Map<string, Set<string>>()
	for (const note of notes)
		for (const sentence of note.sentences) {
			const spelling = fold(clozeOf(sentence).answer)
			const lemmas = filed.get(spelling) ?? new Set()
			filed.set(spelling, lemmas.add(lemmaOf(note, sentence)))
		}
	return {
		lemmas: new Map(
			[
				...patterns.flatMap(({ expression }) => expression?.lemma ?? []),
				...notes.flatMap(lemmasOf),
				// An entry last: its spelling wins over a sentence's own lemma.
				...notes.map(({ fi }) => fi),
			].map((lemma) => [fold(lemma), lemma]),
		),
		entries: new Map(
			notes
				.filter(({ kind }) => kind === "word")
				.map(({ fi }) => [fold(fi), fi]),
		),
		filed: new Map(
			[...filed].flatMap(([spelling, lemmas]) =>
				lemmas.size === 1 ? [[spelling, [...lemmas][0]]] : [],
			),
		),
	}
}

/** Lemma of a sentence's blank. */
export function lemmaOf(note: NoteSource, sentence: SentenceSource): string {
	return sentence.lemma ?? note.fi
}

export function clozeOf(sentence: SentenceSource): Cloze {
	return parseCloze(sentence.fi)!
}

/** The generator's half of the deck, patterns sorted from the easiest. */
export function compileGenerator({
	notes,
	patterns,
	nouns,
}: DeckSources): Pick<CompiledDeck, "patterns" | "nouns"> {
	const entries = new Map(notes.map((note) => [note.id, note.fi]))
	return {
		patterns: patterns.map(compilePattern).sort((a, b) => a.tier - b.tier),
		nouns: Object.fromEntries(
			nouns.map((noun): [string, CompiledNoun] => [
				noun.note,
				{
					classes: noun.classes,
					lemma: entries.get(noun.note)!,
					fi: noun.fi,
					en: mapValues(noun.en, curlyApostrophes),
				},
			]),
		),
	}
}

function compileNote(
	note: NoteSource,
	rank: number,
	clip: (text: string) => string | undefined,
	given: (
		plain: string,
		own: { answer: string; lemma: string },
	) => string[] | undefined,
): CompiledNote {
	const { id, kind, fi } = note
	return {
		id,
		kind,
		fi,
		en: curlyApostrophes(note.en),
		cue: note.cue,
		also: note.also,
		rank,
		audio: clip(fi)!,
		sentences: note.sentences.map((sentence) => {
			const { before, answer, after, plain } = clozeOf(sentence)
			const lemma = lemmaOf(note, sentence)
			return {
				id: sentence.id,
				before,
				answer,
				after,
				hint: hintFor(answer, lemma),
				en: curlyApostrophes(sentence.en),
				cue: sentence.cue,
				audio: clip(plain),
				form: sentence.form,
				given: given(plain, { answer, lemma }),
			}
		}),
	}
}

function compilePattern(pattern: PatternSource): CompiledPattern {
	const { id, tier, accepts, expression } = pattern
	const finnish = parseCloze(pattern.fi)!
	const english = parseCloze(pattern.en)!
	return {
		id,
		tier,
		before: finnish.before,
		role: finnish.answer as Role,
		after: finnish.after,
		enBefore: curlyApostrophes(english.before),
		enSlot: english.answer as EnglishSlot,
		enAfter: curlyApostrophes(english.after),
		accepts,
		expression: expression && {
			note: expression.note,
			blank: expression.blank,
			hint: hintFor(expression.blank, expression.lemma),
		},
	}
}

/** Nothing to hint at when the blank is the dictionary form itself. */
function hintFor(answer: string, lemma: string): string | undefined {
	return answer.toLowerCase() === lemma.toLowerCase() ? undefined : lemma
}

const curlyApostrophes = (text: string): string =>
	text.replaceAll("'", "\u2019")

function noteProblems({ notes, order }: DeckSources): string[] {
	const ids = notes.map((note) => note.id)
	return [
		...duplicates(ids).map((id) => `two notes are called ${id}`),
		...duplicates(order).map((id) => `${id} is ranked twice`),
		...ids.filter((id) => !order.includes(id)).map((id) => `${id} has no rank`),
		...order
			.filter((id) => !ids.includes(id))
			.map((id) => `${id} is ranked but does not exist`),
		// Exact repeats only: the tests apply the app's rule.
		...duplicates(notes.map((note) => note.fi)).map(
			(fi) => `two notes teach "${fi}"`,
		),
		...duplicates(
			notes.map(({ en, cue }) => (cue ? `${en} [${cue}]` : en)),
		).map((prompt) => `two notes ask for "${prompt}"`),
		...notes.flatMap((note) =>
			(note.also ?? [])
				.filter(
					(fi) => fi === note.fi || !notes.some((other) => other.fi === fi),
				)
				.map(
					(fi) => `${note.id} also takes "${fi}", which no other note teaches`,
				),
		),
		...duplicates(clipTexts(notes).sentences).map(
			(fi) => `"${fi}" appears twice`,
		),
		...notes.flatMap(sentenceProblems),
	]
}

function sentenceProblems(note: NoteSource): string[] {
	const ids = note.sentences.map((sentence) => sentence.id)
	const isWord = note.kind === "word"
	return [
		...duplicates(ids).map((id) => `${note.id} has two sentences ${id}`),
		...(isWord === !/[ ,.!?]/.test(note.fi)
			? []
			: [`${note.id} is not ${isWord ? "a single word" : "an expression"}`]),
		...note.sentences
			.filter((sentence) => !isWord && !sentence.lemma)
			.map((sentence) => `${note.id} ${sentence.id} has no lemma`),
	]
}

function generatorProblems({ notes, patterns, nouns }: DeckSources): string[] {
	const words = new Map(notes.map((note) => [note.id, note]))
	return [
		...duplicates(patterns.map((pattern) => pattern.id)).map(
			(id) => `two patterns are called ${id}`,
		),
		...duplicates(nouns.map((noun) => noun.note)).map(
			(id) => `${id} has two noun entries`,
		),
		...nouns
			.filter((noun) => words.get(noun.note)?.kind !== "word")
			.map((noun) => `noun ${noun.note} is not a word note`),
		...nouns
			.filter((noun) => noun.classes.includes("place") !== !!noun.place)
			.map((noun) => `noun ${noun.note} must say inner or outer`),
		...patterns.flatMap((pattern) => expressionProblems(pattern, words)),
		...patterns.flatMap((pattern) => missingForms(pattern, nouns)),
	]
}

function expressionProblems(
	{ id, fi, expression }: PatternSource,
	notes: ReadonlyMap<string, NoteSource>,
): string[] {
	if (!expression) return []
	const occurrences = parseCloze(fi)!.before.split(expression.blank).length - 1
	return [
		...(notes.get(expression.note)?.kind === "expression"
			? []
			: [`pattern ${id} comes from no known expression`]),
		...(occurrences === 1
			? []
			: [`pattern ${id} must hold "${expression.blank}" once before its hole`]),
	]
}

function missingForms(
	pattern: PatternSource,
	nouns: readonly NounSource[],
): string[] {
	const role = parseCloze(pattern.fi)!.answer as Role
	const slot = parseCloze(pattern.en)!.answer as EnglishSlot
	return nouns
		.filter((noun) =>
			noun.classes.some((name) => pattern.accepts.includes(name)),
		)
		.filter((noun) => !noun.fi[role] || !noun.en[slot])
		.map(
			(noun) =>
				`noun ${noun.note} needs ${role} and "${slot}" for ${pattern.id}`,
		)
}

function duplicates(values: readonly string[]): string[] {
	const seen = new Set<string>()
	const repeated = new Set<string>()
	for (const value of values) {
		if (seen.has(value)) repeated.add(value)
		seen.add(value)
	}
	return [...repeated]
}

function mapValues<K extends string>(
	record: Partial<Record<K, string>>,
	change: (value: string) => string,
): Partial<Record<K, string>> {
	return Object.fromEntries(
		Object.entries<string | undefined>(record).map(([key, value]) => [
			key,
			value && change(value),
		]),
	) as Partial<Record<K, string>>
}
