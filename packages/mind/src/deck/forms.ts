import { parseCloze } from "./cloze.ts"
import type { CompiledForms } from "./compiled.ts"
import { fold } from "../spelling.ts"
import { ENTRY_FORM, formName } from "./formName.ts"
import type { DeckSources, NounSource } from "./schema.ts"

/**
 * What the deck's morphology check reads in each word of the deck, as
 * `lemma|form` per reading: `data/fi/attestation.generated.json`.
 */
export type Tokens = Record<string, { voikko: string[]; omorfi: string[] }>

interface Reading {
	lemma: string
	form: string
}

/** The case behind a place's `at`, `to` and `from`. */
const PLACE_CASES = {
	inner: { at: "ine", to: "ill", from: "ela" },
	outer: { at: "ade", to: "all", from: "abl" },
} as const

function nounForms({ fi, place }: NounSource): [string, string][] {
	return Object.entries(fi).flatMap(([role, spelling]): [string, string][] => {
		if (role === "at" || role === "to" || role === "from")
			return place ? [[spelling, `sg ${PLACE_CASES[place][role]}`]] : []
		return [[spelling, `sg ${role}`]]
	})
}

const readingsOf = ({ voikko, omorfi }: Tokens[string]): Reading[] =>
	(voikko.length > 0 ? voikko : omorfi).map((reading) => {
		const [lemma, form] = reading.split("|")
		return { lemma, form }
	})

const isCapitalised = (word: string): boolean =>
	word[0] !== word[0].toLowerCase()

/** What `givenWords` reads of the deck, by fold and as the deck spells it. */
export interface AskedWords {
	lemmas: ReadonlyMap<string, string>
	/** The entries that are one word. */
	entries: ReadonlyMap<string, string>
	/** A spelling the sentences blank, as they file it when they all agree. */
	filed: ReadonlyMap<string, string>
}

/**
 * Each word of a sentence as the dictionary gives it, for the card that asks
 * for the sentence from its words; `undefined` when one of them may be two
 * words. A spelling is read among the words the deck asks for and as the name
 * it may be: `Anna` is also what `antaa` gives. A form the deck teaches as an
 * entry stays that entry: `missä`, not the `mikä` it comes from.
 */
export function givenWords(
	plain: string,
	own: { answer: string; lemma: string },
	deck: AskedWords,
	tokens: Tokens,
): string[] | undefined {
	const read = (word: string): string | undefined => {
		const readings = word in tokens ? readingsOf(tokens[word]) : []
		// A word that never changes is its own dictionary form, whatever it is
		// filed under: `tänne`, not `täällä`.
		const itself = deck.lemmas.get(fold(word))
		const changes = readings.some(({ form }) => form !== "inv")
		if (itself && !changes) return itself
		const [basic, ...others] = new Set(
			readings.flatMap(({ lemma }) => {
				const asked = deck.lemmas.get(fold(lemma))
				if (asked) return [asked]
				return isCapitalised(lemma) && isCapitalised(word) ? [lemma] : []
			}),
		)
		return others.length > 0 ? undefined : basic
	}
	const given: string[] = []
	for (const word of plain.replace(/[.,!?:]/g, "").split(" ")) {
		const certain = read(word)
		// The deck knows better than the analysers what a word it blanks is:
		// `hitaammin` is of `hitaasti`, not of `hidas`.
		const filed = certain && (deck.filed.get(fold(word)) ?? certain)
		const basic = fold(word) === fold(own.answer) ? own.lemma : filed
		if (!basic) return undefined
		const spelled = (certain && deck.entries.get(fold(word))) ?? basic
		// Only a word written with a capital can be a name: `suomea` is the
		// language, whose entry is the country.
		given.push(isCapitalised(word) ? spelled : spelled.toLowerCase())
	}
	return given
}

/**
 * By spelling, the persons it may be as a verb the deck asks for, whatever
 * else it also is: `etsin` is a noun too. An order names no subject.
 */
export function compilePersons(
	notes: DeckSources["notes"],
	deck: AskedWords,
	tokens: Tokens,
): Record<string, string[]> {
	const persons: Record<string, string[]> = {}
	const read = (spelling: string, form: string) => {
		const tags = form.split(" ")
		const found = tags.filter((tag) => /^(sg|pl)[12]$/.test(tag))
		if (found.length === 0 || tags.includes("imp")) return
		const key = fold(spelling)
		persons[key] = [...new Set([...(persons[key] ?? []), ...found])]
	}
	// What a sentence says of its own word holds, whatever word the analysers
	// file it under: `seisot`, of `seistä`.
	for (const { sentences } of notes)
		for (const { fi, form } of sentences) read(parseCloze(fi)!.answer, form)
	for (const [spelling, token] of Object.entries(tokens))
		for (const { lemma, form } of readingsOf(token))
			if (deck.lemmas.has(fold(lemma))) read(spelling, form)
	return persons
}

/**
 * For each word the deck asks for, the spellings that are forms of it, each
 * with its label when one name is certain and `""` when it is not: a spelling
 * that is two forms of the word (`voi`), also another word of the deck
 * (`voit`, of `voida` and of `voi`), or a word the deck asks for in itself
 * (`missään`, which one analyser reads as a form of `mikä`). A form is then
 * never explained as another word, and named only when the name cannot be
 * wrong.
 *
 * An entry that is also a form of a word the deck does not teach (`koe`, of
 * `kokea`) is listed under that word too, so that it is known to have two
 * readings.
 */
export function compileForms(
	{ notes, nouns, patterns }: DeckSources,
	tokens: Tokens,
): CompiledForms {
	const readings = new Map<string, Reading[]>()
	const read = (spelling: string, lemma: string, form: string) => {
		const key = fold(spelling)
		const known = readings.get(key) ?? []
		readings.set(key, known)
		known.push({ lemma: fold(lemma), form })
	}
	const entries = new Set(notes.map((note) => fold(note.fi)))
	const asked = new Set(entries)
	/** `missä` is an entry, and what its own note files under `mikä`. */
	const filedUnder = new Set<string>()
	const declare = (lemma: string, spelling: string, form: string) => {
		read(spelling, lemma, form)
		read(lemma, lemma, ENTRY_FORM)
		asked.add(fold(lemma))
	}

	const byId = new Map(notes.map((note) => [note.id, note]))
	for (const note of notes) {
		read(note.fi, note.fi, ENTRY_FORM)
		for (const sentence of note.sentences) {
			const lemma = sentence.lemma ?? note.fi
			const { answer } = parseCloze(sentence.fi)!
			declare(lemma, answer, sentence.form)
			if (fold(answer) === fold(note.fi) && fold(lemma) !== fold(note.fi))
				filedUnder.add(`${fold(lemma)}/${fold(answer)}`)
		}
	}
	for (const noun of nouns)
		for (const [spelling, form] of nounForms(noun))
			declare(byId.get(noun.note)!.fi, spelling, form)
	for (const { expression } of patterns)
		if (expression) declare(expression.lemma, expression.blank, expression.form)
	for (const [spelling, token] of Object.entries(tokens))
		for (const { lemma, form } of readingsOf(token)) read(spelling, lemma, form)

	// `me` is plural as the dictionary gives it: for such a word the plural is
	// no part of a form's name.
	const pluralOnly = new Set(
		[...readings].flatMap(([spelling, list]) =>
			list
				.filter(
					({ lemma, form }) =>
						lemma === spelling && /\bnom\b/.test(form) && /\bpl\b/.test(form),
				)
				.map(({ lemma }) => lemma),
		),
	)
	const nameOf = ({ lemma, form }: Reading): string | null =>
		formName(pluralOnly.has(lemma) ? form.replace(/\bpl\b/, "sg") : form)

	const forms: CompiledForms = {}
	for (const [spelling, list] of readings)
		for (const lemma of new Set(list.map((reading) => reading.lemma))) {
			if (!asked.has(lemma) && !entries.has(spelling)) continue
			if (filedUnder.has(`${lemma}/${spelling}`)) continue
			const own = list.filter((reading) => reading.lemma === lemma)
			const names = new Set(own.map(nameOf))
			const alsoAnotherWord = list.some(
				(reading) => reading.lemma !== lemma && entries.has(reading.lemma),
			)
			const isItsOwnWord = spelling !== lemma && asked.has(spelling)
			const certain =
				names.size === 1 &&
				!names.has(null) &&
				!alsoAnotherWord &&
				!isItsOwnWord
			const { form } = own[0]
			forms[lemma] ??= {}
			forms[lemma][spelling] = certain
				? pluralOnly.has(lemma)
					? form.replace(/\bpl\b/, "sg")
					: form
				: ""
		}
	return forms
}
